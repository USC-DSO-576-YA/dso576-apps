// Shared repo-provisioning logic, used by BOTH the student "Provision my repo"
// button (app/api/provision) and the daily cron backstop
// (app/api/cron/provision-repos). Idempotent: safe to run repeatedly.

import {
  githubConfigured,
  repoOwner,
  uscId,
  studentRepoName,
  createFromTemplate,
  inviteCollaborator,
  inviteToOrg,
  repoExists,
  htmlUrl,
  cloneUrl,
} from "@/lib/github";
import {
  ONBOARDING_KIND,
  getRepo,
  upsertRepo,
  type StudentRow,
  type RepoRow,
} from "@/lib/students";
import { findSection } from "@/lib/sections";

export interface ProvisionResult {
  status: "invited" | "error";
  repo_url: string | null;
  repo_full_name: string | null;
  org?: string | null;
  error?: string;
}

/**
 * Resolve the provisioning org for a student: student → section → instructor →
 * github_org (§2.5/§3.1). Falls back to the configured default org when the
 * section can't be resolved (e.g. quiz app unreachable) so provisioning still
 * targets a real org rather than aborting.
 */
async function resolveOrg(student: StudentRow): Promise<string> {
  try {
    const section = await findSection(student.section_id);
    if (section?.github_org) return section.github_org;
  } catch (e) {
    console.warn(`[provision] org resolve for ${student.email}:`, e instanceof Error ? e.message : e);
  }
  return repoOwner();
}

/**
 * Ensure `student` has their onboarding repo: create it from the template if
 * missing, invite them with push access, and record the result in cw_repos.
 * Returns the current state. Never throws — failures are captured as status
 * "error" so a cron sweep keeps going for the rest of the roster.
 */
export async function provisionOnboardingRepo(student: StudentRow): Promise<ProvisionResult> {
  if (!githubConfigured()) return { status: "error", repo_url: null, repo_full_name: null, error: "not_configured" };
  if (!student.github_username) return { status: "error", repo_url: null, repo_full_name: null, error: "no_github" };

  // Per-instructor org, resolved from the student's section (§2.5).
  const org = await resolveOrg(student);
  const owner = repoOwner(org);
  const repo = studentRepoName(uscId(student.email));
  const coords = { owner, repo };
  const repo_full_name = `${owner}/${repo}`;
  const repo_url = htmlUrl(coords);

  // Already done? Return the recorded row without touching GitHub again.
  const existing = await getRepo(student.id, ONBOARDING_KIND);
  if (existing && existing.status === "invited") {
    return {
      status: "invited",
      repo_url: existing.repo_url,
      repo_full_name: existing.repo_full_name,
      org: existing.org,
    };
  }

  const base: Omit<RepoRow, "status" | "error"> = {
    student_id: student.id,
    kind: ONBOARDING_KIND,
    repo_full_name,
    repo_url,
    org,
    github_username: student.github_username,
  };

  try {
    if (!(await repoExists(coords))) {
      await createFromTemplate(coords, `DSO-576 onboarding repo for ${student.name}`);
    }
    // Repo access (required): add the student as a push collaborator on their repo.
    await inviteCollaborator(coords, student.github_username);
    // Org membership (best-effort): make them part of their instructor's org. A
    // token missing "Members: write" shouldn't block repo access they already
    // have, so we log and continue rather than failing the whole provision.
    try {
      await inviteToOrg(owner, student.github_username);
    } catch (orgErr) {
      console.warn(`[provision] org invite for ${student.email}:`, orgErr instanceof Error ? orgErr.message : orgErr);
    }
    await upsertRepo({ ...base, status: "invited", error: null });
    return { status: "invited", repo_url, repo_full_name, org };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[provision] ${student.email}:`, msg);
    await upsertRepo({ ...base, status: "error", error: msg.slice(0, 500) });
    return { status: "error", repo_url, repo_full_name, org, error: msg };
  }
}

/**
 * Convenience for the clone command shown to a student, even pre-provision. The
 * `org` param is the per-instructor org resolved by the caller (§2.5); when
 * omitted it uses the configured default so this stays usable without a section.
 */
export function expectedClone(email: string, org?: string): { repo: string; clone: string; folder: string } {
  const owner = repoOwner(org);
  const repo = studentRepoName(uscId(email));
  return { repo: `${owner}/${repo}`, clone: cloneUrl({ owner, repo }), folder: repo };
}
