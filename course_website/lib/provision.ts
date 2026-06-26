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

export interface ProvisionResult {
  status: "invited" | "error";
  repo_url: string | null;
  repo_full_name: string | null;
  error?: string;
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

  const owner = repoOwner();
  const repo = studentRepoName(uscId(student.email));
  const coords = { owner, repo };
  const repo_full_name = `${owner}/${repo}`;
  const repo_url = htmlUrl(coords);

  // Already done? Return the recorded row without touching GitHub again.
  const existing = await getRepo(student.id, ONBOARDING_KIND);
  if (existing && existing.status === "invited") {
    return { status: "invited", repo_url: existing.repo_url, repo_full_name: existing.repo_full_name };
  }

  const base: Omit<RepoRow, "status" | "error"> = {
    student_id: student.id,
    kind: ONBOARDING_KIND,
    repo_full_name,
    repo_url,
    github_username: student.github_username,
  };

  try {
    if (!(await repoExists(coords))) {
      await createFromTemplate(coords, `DSO-576 onboarding repo for ${student.name}`);
    }
    // Repo access (required): add the student as a push collaborator on their repo.
    await inviteCollaborator(coords, student.github_username);
    // Org membership (best-effort): make them part of USC-DSO-576-Shi. A token
    // missing "Members: write" shouldn't block repo access they already have, so
    // we log and continue rather than failing the whole provision.
    try {
      await inviteToOrg(owner, student.github_username);
    } catch (orgErr) {
      console.warn(`[provision] org invite for ${student.email}:`, orgErr instanceof Error ? orgErr.message : orgErr);
    }
    await upsertRepo({ ...base, status: "invited", error: null });
    return { status: "invited", repo_url, repo_full_name };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[provision] ${student.email}:`, msg);
    await upsertRepo({ ...base, status: "error", error: msg.slice(0, 500) });
    return { status: "error", repo_url, repo_full_name, error: msg };
  }
}

/** Convenience for the clone command shown to a student, even pre-provision. */
export function expectedClone(email: string): { repo: string; clone: string; folder: string } {
  const owner = repoOwner();
  const repo = studentRepoName(uscId(email));
  return { repo: `${owner}/${repo}`, clone: cloneUrl({ owner, repo }), folder: repo };
}
