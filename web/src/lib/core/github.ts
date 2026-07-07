import { getServiceClient } from "../db";
import { uscId } from "./identity";

// GitHub provisioning (consolidation plan §4 core layer). Ported from
// course_website lib/github.ts (REST wrappers) + lib/provision.ts (idempotent
// provisioning) + the cw_repos half of lib/students.ts, now DB-direct — the
// old findSection-over-HTTP hop is a plain core query.
//
// Model:
// - A repo "kind" IS its name prefix ("01-onboarding", "02", …). cw_repos is
//   unique(student_id, kind), so provisioning is idempotent per (student, kind).
// - Repo name = `<prefix>-<uscId(email)>` — the USC email local part, made
//   repo-safe (core/identity.uscId). Debug students (NULL email) therefore have
//   no repo name and are NON-PROVISIONABLE: clean error result, never a throw.
// - Org resolved PER STUDENT: student → section → instructors.github_org,
//   falling back to GITHUB_REPO_OWNER (then the Peng org constant).
// - All GitHub calls authenticate with GITHUB_PROVISION_TOKEN (fine-grained PAT
//   scoped to both orgs: Administration + Contents read/write, Members write;
//   or classic `repo` + `admin:org`).

const API = "https://api.github.com";

/** Week 1's repo kind/prefix — the /setup completion provisions this one. */
export const ONBOARDING_KIND = "01-onboarding";

export interface RepoCoords {
  owner: string; // e.g. USC-DSO-576-PS
  repo: string; // e.g. 01-onboarding-jtrojan
}

/** True when a provisioning token is configured (repo creation is possible). */
export function githubConfigured(): boolean {
  return Boolean(process.env.GITHUB_PROVISION_TOKEN);
}

/**
 * Org that owns a student's repos. Pass the per-instructor org resolved from
 * the student's section; falls back to GITHUB_REPO_OWNER, then the Peng org.
 */
export function repoOwner(org?: string | null): string {
  return org?.trim() || process.env.GITHUB_REPO_OWNER?.trim() || "USC-DSO-576-PS";
}

/**
 * "owner/name" of the WEEK-1 template repo (GITHUB_TEMPLATE_REPO). Weekly
 * templates live in hw_weeks (phase 5) and are passed explicitly instead.
 */
export function templateRepo(): RepoCoords {
  const full =
    process.env.GITHUB_TEMPLATE_REPO?.trim() || "USC-DSO-576-PS/01-onboarding-template";
  const [owner, repo] = full.split("/");
  return { owner, repo };
}

/**
 * Per-student repo name: `<prefix>-<usc id>`, e.g. "01-onboarding-jdoe".
 * The prefix IS the cw_repos `kind`. (The old GITHUB_REPO_PREFIX env is dead.)
 */
export function studentRepoName(prefix: string, uscUsername: string): string {
  return `${prefix}-${uscUsername}`;
}

export function htmlUrl({ owner, repo }: RepoCoords): string {
  return `https://github.com/${owner}/${repo}`;
}
export function cloneUrl({ owner, repo }: RepoCoords): string {
  return `https://github.com/${owner}/${repo}.git`;
}

function headers(): HeadersInit {
  return {
    Authorization: `Bearer ${process.env.GITHUB_PROVISION_TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}

/** GET /repos/{owner}/{repo} → true if it already exists. */
export async function repoExists(c: RepoCoords): Promise<boolean> {
  const res = await fetch(`${API}/repos/${c.owner}/${c.repo}`, { headers: headers() });
  if (res.status === 200) return true;
  if (res.status === 404) return false;
  throw new Error(`repoExists ${res.status}: ${await res.text()}`);
}

/**
 * Create a private repo for the student from a template repo (default: the
 * week-1 template). The template must be marked "Template repository".
 */
export async function createFromTemplate(
  target: RepoCoords,
  description: string,
  template: RepoCoords = templateRepo()
): Promise<void> {
  const res = await fetch(`${API}/repos/${template.owner}/${template.repo}/generate`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      owner: target.owner,
      name: target.repo,
      private: true,
      description,
      include_all_branches: false,
    }),
  });
  // 201 created; 422 can mean "name already exists" (a race) — treat as ok.
  if (res.status === 201) return;
  if (res.status === 422 && (await repoExists(target))) return;
  throw new Error(`createFromTemplate ${res.status}: ${await res.text()}`);
}

/** PUT /repos/{owner}/{repo}/collaborators/{username} — invite with push access. */
export async function inviteCollaborator(c: RepoCoords, username: string): Promise<void> {
  const res = await fetch(`${API}/repos/${c.owner}/${c.repo}/collaborators/${username}`, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify({ permission: "push" }),
  });
  // 201 = invitation created, 204 = already a collaborator. Both fine.
  if (res.status === 201 || res.status === 204) return;
  throw new Error(`inviteCollaborator ${res.status}: ${await res.text()}`);
}

/**
 * PUT /orgs/{org}/memberships/{username} — invite the student to join the org
 * as a member. Returns "active" once accepted, "pending" until then.
 */
export async function inviteToOrg(
  org: string,
  username: string
): Promise<"active" | "pending"> {
  const res = await fetch(`${API}/orgs/${org}/memberships/${username}`, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify({ role: "member" }),
  });
  if (res.status === 200 || res.status === 201) {
    const body = (await res.json().catch(() => ({}))) as { state?: string };
    return body.state === "active" ? "active" : "pending";
  }
  throw new Error(`inviteToOrg ${res.status}: ${await res.text()}`);
}

// ---------------------------------------------------------------------------
// cw_repos bookkeeping (kind = repo prefix; unique(student_id, kind)).
// ---------------------------------------------------------------------------

export interface RepoRow {
  student_id: string;
  kind: string;
  repo_full_name: string;
  repo_url: string;
  github_username: string;
  org: string | null; // resolved provisioning org, recorded for auditing
  status: string; // pending | invited | error
  error: string | null;
}

export async function getRepo(studentId: string, kind: string): Promise<RepoRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("cw_repos")
    .select("student_id, kind, repo_full_name, repo_url, github_username, org, status, error")
    .eq("student_id", studentId)
    .eq("kind", kind)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as RepoRow) ?? null;
}

export async function upsertRepo(row: RepoRow): Promise<void> {
  const db = getServiceClient();
  const { error } = await db
    .from("cw_repos")
    .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "student_id,kind" });
  if (error) throw new Error(error.message);
}

/** Every provisioned repo for a student (feeds /me's Repos section, phase 6). */
export async function listReposForStudent(studentId: string): Promise<RepoRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("cw_repos")
    .select("student_id, kind, repo_full_name, repo_url, github_username, org, status, error")
    .eq("student_id", studentId)
    .order("kind", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as RepoRow[];
}

// ---------------------------------------------------------------------------
// Org resolution: student → section → instructors.github_org → fallback.
// ---------------------------------------------------------------------------

/**
 * The provisioning org for a section (instructors.github_org via the section's
 * instructor). Debug/shared sections (no instructor) and unknown sections fall
 * back to the configured default org so a lookup hiccup never aborts a batch.
 */
export async function resolveOrgForSection(sectionId: string | null): Promise<string> {
  if (!sectionId) return repoOwner();
  try {
    const db = getServiceClient();
    const { data, error } = await db
      .from("sections")
      .select("id, instructors(github_org)")
      .eq("id", sectionId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const row = data as unknown as { instructors: { github_org: string | null } | null } | null;
    if (row?.instructors?.github_org) return row.instructors.github_org;
  } catch (e) {
    console.warn(
      `[provision] org resolve for section ${sectionId}:`,
      e instanceof Error ? e.message : e
    );
  }
  return repoOwner();
}

// ---------------------------------------------------------------------------
// Provisioning (idempotent per (student, kind); never throws).
// ---------------------------------------------------------------------------

export interface ProvisionableStudent {
  id: string;
  name: string;
  email: string | null; // NULL = preview student = non-provisionable
  section_id: string | null;
  github_username: string | null;
  /** Instructor preview student — never provisioned (belt: email is NULL anyway). */
  is_preview?: boolean;
}

export interface ProvisionResult {
  status: "invited" | "error";
  /** True when nothing was done because the repo was already provisioned. */
  skipped?: boolean;
  repo_url: string | null;
  repo_full_name: string | null;
  org?: string | null;
  /** Machine code: not_configured | not_provisionable | no_github | github_error */
  error?: string;
}

/** Load the provisioning view of a student (github_username isn't on StudentIdentity). */
export async function getProvisionableStudent(
  studentId: string
): Promise<ProvisionableStudent | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select("id, name, email, section_id, github_username, preview_owner")
    .eq("id", studentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const rec = data as Record<string, unknown>;
  return {
    id: String(rec.id),
    name: String(rec.name),
    email: (rec.email as string | null) ?? null,
    section_id: (rec.section_id as string | null) ?? null,
    github_username: (rec.github_username as string | null) ?? null,
    is_preview: (rec.preview_owner ?? null) !== null,
  };
}

/**
 * Ensure `student` has their `kind` repo: create it from the template if
 * missing, invite them with push access, best-effort org invite, and record
 * the result in cw_repos. Idempotent — an existing invited row short-circuits
 * (skipped: true) without touching GitHub. Never throws: precondition failures
 * (no token / debug student / no GitHub username) return a clean error result
 * WITHOUT writing a row; GitHub failures are recorded as status "error" so a
 * batch sweep keeps going and a re-run retries them.
 */
export async function provisionRepo(
  student: ProvisionableStudent,
  kind: string = ONBOARDING_KIND,
  template?: RepoCoords
): Promise<ProvisionResult> {
  if (!githubConfigured()) {
    return { status: "error", repo_url: null, repo_full_name: null, error: "not_configured" };
  }
  // PREVIEW students are never provisioned (their NULL email would refuse
  // below anyway — this guard makes the rule explicit and future-proof).
  if (student.is_preview) {
    return { status: "error", repo_url: null, repo_full_name: null, error: "not_provisionable" };
  }
  // Emailless students have no USC id → no repo name. Clean error.
  if (!student.email) {
    return { status: "error", repo_url: null, repo_full_name: null, error: "not_provisionable" };
  }
  if (!student.github_username) {
    return { status: "error", repo_url: null, repo_full_name: null, error: "no_github" };
  }

  // Per-instructor org, resolved from the student's section.
  const org = await resolveOrgForSection(student.section_id);
  const owner = repoOwner(org);
  const repo = studentRepoName(kind, uscId(student.email));
  const coords = { owner, repo };
  const repo_full_name = `${owner}/${repo}`;
  const repo_url = htmlUrl(coords);

  // Already done? Return the recorded row without touching GitHub again.
  const existing = await getRepo(student.id, kind);
  if (existing && existing.status === "invited") {
    return {
      status: "invited",
      skipped: true,
      repo_url: existing.repo_url,
      repo_full_name: existing.repo_full_name,
      org: existing.org,
    };
  }

  const base: Omit<RepoRow, "status" | "error"> = {
    student_id: student.id,
    kind,
    repo_full_name,
    repo_url,
    org,
    github_username: student.github_username,
  };

  try {
    if (!(await repoExists(coords))) {
      await createFromTemplate(coords, `DSO-576 ${kind} repo for ${student.name}`, template);
    }
    // Repo access (required): add the student as a push collaborator.
    await inviteCollaborator(coords, student.github_username);
    // Org membership (best-effort): a token missing "Members: write" shouldn't
    // block repo access they already have — log and continue.
    try {
      await inviteToOrg(owner, student.github_username);
    } catch (orgErr) {
      console.warn(
        `[provision] org invite for ${student.email}:`,
        orgErr instanceof Error ? orgErr.message : orgErr
      );
    }
    await upsertRepo({ ...base, status: "invited", error: null });
    return { status: "invited", repo_url, repo_full_name, org };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[provision] ${student.email}:`, msg);
    await upsertRepo({ ...base, status: "error", error: msg.slice(0, 500) });
    return { status: "error", repo_url, repo_full_name, org, error: "github_error" };
  }
}

/**
 * The repo a student is EXPECTED to have for `kind`, even pre-provision (feeds
 * the /hw "repo not yet created" edge state and the setup clone command).
 * Null for debug students (no email → no repo name).
 */
export function expectedRepo(
  kind: string,
  email: string | null,
  org?: string | null
): { repo_full_name: string; repo_url: string; clone_url: string; folder: string } | null {
  if (!email) return null;
  const owner = repoOwner(org);
  const repo = studentRepoName(kind, uscId(email));
  const coords = { owner, repo };
  return {
    repo_full_name: `${owner}/${repo}`,
    repo_url: htmlUrl(coords),
    clone_url: cloneUrl(coords),
    folder: repo,
  };
}
