import { getServiceClient } from "../db";

// Student id for repo names = the USC email local-part (before the @), lowercased
// and made repo-name-safe. "John.Doe@usc.edu" -> "john-doe". Relocated here from
// the identity layer during FERPA de-identification (the app no longer stores
// email; this whole per-student GitHub subsystem is removed in a later wave, but
// until then it owns its own uscId).
function uscId(email: string): string {
  const local = email.split("@")[0] ?? "";
  return local
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// GitHub provisioning (consolidation plan §4 core layer). Ported from
// course_website lib/github.ts (REST wrappers) + lib/provision.ts (idempotent
// provisioning) + the cw_repos half of lib/students.ts, now DB-direct — the
// old findSection-over-HTTP hop is a plain core query.
//
// Model:
// - A repo "kind" IS its name prefix ("01-onboard", "02-trace", …). cw_repos is
//   unique(student_id, kind), so provisioning is idempotent per (student, kind).
// - Repo name = `<prefix>-<uscId(email)>` — the USC email local part, made
//   repo-safe (core/identity.uscId). Debug students (NULL email) therefore have
//   no repo name and are NON-PROVISIONABLE: clean error result, never a throw.
// - Org resolved PER STUDENT: student → section → instructors.github_org.
//   Resolution failures THROW (never a silent default org) — provisionRepo
//   records them as cw_repos error rows so a repo is never created in the
//   wrong instructor's org.
// - All GitHub calls authenticate with GITHUB_PROVISION_TOKEN (fine-grained PAT
//   scoped to both orgs: Administration + Contents read/write, Members write;
//   or classic `repo` + `admin:org`).

const API = "https://api.github.com";

/**
 * Canonical per-module repo-name prefixes (cw_repos.kind), indexed by quiz
 * number 1..13. Each prefix is the module folder slug in the course-contents
 * repo (`course_contents/modules/NN-slug`) and the name of the student's repo
 * is `<prefix>-<usc id>`. KEEP IN SYNC with `scripts/provision_week.py`
 * (MODULE_SLUGS) and `course_contents/modules/README.md`.
 */
export const MODULE_SLUGS: Record<number, string> = {
  1: "01-onboard",
  2: "02-trace",
  3: "03-frame",
  4: "04-unpack",
  5: "05-encode",
  6: "06-analyze",
  7: "07-connect",
  8: "08-architect",
  9: "09-audit",
  10: "10-test",
  11: "11-prove",
  12: "12-refactor",
  13: "13-iterate",
};

/** Week 1's repo kind/prefix — the /setup completion provisions this one. */
export const ONBOARDING_KIND = MODULE_SLUGS[1]; // "01-onboard"

export interface RepoCoords {
  owner: string; // e.g. USC-DSO-576-PS
  repo: string; // e.g. 01-onboard-jtrojan
}

/** True when a provisioning token is configured (repo creation is possible). */
export function githubConfigured(): boolean {
  return Boolean(process.env.GITHUB_PROVISION_TOKEN);
}

/**
 * Org that owns a student's repos. Pass the per-instructor org resolved from
 * the student's section; falls back to GITHUB_REPO_OWNER, then the Peng org.
 * NOTE: provisioning never uses the fallback anymore (resolveOrgForSection
 * throws instead of defaulting) — it remains only as expectedRepo's deliberate
 * default for pre-provision display.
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
    process.env.GITHUB_TEMPLATE_REPO?.trim() || "USC-DSO-576-PS/01-onboard-template";
  const [owner, repo] = full.split("/");
  return { owner, repo };
}

/**
 * Per-student repo name: `<prefix>-<usc id>`, e.g. "01-onboard-jdoe".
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

// Retry/backoff (serverless-safe): transient GitHub failures — 429, 5xx,
// network errors, and 403 rate limits (Retry-After header or a
// secondary-rate-limit body) — are retried up to MAX_RETRIES times with a
// short jittered backoff. Retry-After is honored but capped so the worst case
// (2 waits) stays well under a serverless function budget. Deterministic
// statuses (401 bad token, 404, 422 validation) fail immediately.

const MAX_RETRIES = 2; // total attempts = 3
const RETRY_AFTER_CAP_MS = 6_000; // 2 capped waits ≈ 12s worst case

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jitteredBackoffMs(): number {
  return 1_000 + Math.random() * 2_000; // ~1–3s
}

function retryAfterMs(res: Response): number | null {
  const raw = res.headers.get("retry-after");
  const secs = raw === null ? NaN : Number(raw);
  return Number.isFinite(secs) && secs >= 0
    ? Math.min(secs * 1_000, RETRY_AFTER_CAP_MS)
    : null;
}

/** null = don't retry this response; else ms to wait before the next try. */
async function retryDelayMs(res: Response): Promise<number | null> {
  if (res.status === 429 || res.status >= 500) {
    return retryAfterMs(res) ?? jitteredBackoffMs();
  }
  if (res.status === 403) {
    // 403 is ambiguous: rate limit (retryable) vs real permission denial (not).
    const fromHeader = retryAfterMs(res);
    if (fromHeader !== null) return fromHeader;
    const peek = await res
      .clone()
      .text()
      .catch(() => "");
    if (/secondary rate limit|abuse detection|rate limit exceeded/i.test(peek)) {
      return jitteredBackoffMs();
    }
  }
  return null;
}

/**
 * fetch against the GitHub API with auth headers + transient-failure retries.
 * All GitHub calls in this module go through here. Returns the (last)
 * response — status handling stays with each caller.
 */
async function githubFetch(path: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, { ...init, headers: headers() });
    } catch (e) {
      if (attempt >= MAX_RETRIES) throw e; // network error, retries exhausted
      await sleep(jitteredBackoffMs());
      continue;
    }
    if (attempt < MAX_RETRIES) {
      const delay = await retryDelayMs(res);
      if (delay !== null) {
        await sleep(delay);
        continue;
      }
    }
    return res;
  }
}

/** GET /repos/{owner}/{repo} → true if it already exists. */
export async function repoExists(c: RepoCoords): Promise<boolean> {
  const res = await githubFetch(`/repos/${c.owner}/${c.repo}`);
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
  const res = await githubFetch(`/repos/${template.owner}/${template.repo}/generate`, {
    method: "POST",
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
  const res = await githubFetch(`/repos/${c.owner}/${c.repo}/collaborators/${username}`, {
    method: "PUT",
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
  const res = await githubFetch(`/orgs/${org}/memberships/${username}`, {
    method: "PUT",
    body: JSON.stringify({ role: "member" }),
  });
  if (res.status === 200 || res.status === 201) {
    const body = (await res.json().catch(() => ({}))) as { state?: string };
    return body.state === "active" ? "active" : "pending";
  }
  throw new Error(`inviteToOrg ${res.status}: ${await res.text()}`);
}

/**
 * Best-effort revoke of `username`'s access to a repo: cancel any pending
 * repo invitation for them, then remove them as a collaborator. Used when an
 * admin corrects a mistyped GitHub username — the stale account must not keep
 * (pending) access. NEVER throws: a failure here must not block the roster
 * edit (the cw_repos error row already tells the admin to re-provision).
 */
export async function revokeRepoAccess(c: RepoCoords, username: string): Promise<void> {
  const who = username.toLowerCase();
  try {
    const res = await githubFetch(`/repos/${c.owner}/${c.repo}/invitations`);
    if (res.status === 200) {
      const invites = (await res.json().catch(() => [])) as {
        id: number;
        invitee?: { login?: string } | null;
      }[];
      for (const inv of invites) {
        if ((inv.invitee?.login ?? "").toLowerCase() !== who) continue;
        await githubFetch(`/repos/${c.owner}/${c.repo}/invitations/${inv.id}`, {
          method: "DELETE",
        });
      }
    }
    // 204 removed, 404 was never a collaborator — both fine, nothing to check.
    await githubFetch(`/repos/${c.owner}/${c.repo}/collaborators/${username}`, {
      method: "DELETE",
    });
  } catch (e) {
    console.warn(
      `[provision] revoke ${username} on ${c.owner}/${c.repo}:`,
      e instanceof Error ? e.message : e
    );
  }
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

export async function getRepo(accountId: string, kind: string): Promise<RepoRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("cw_repos")
    .select("student_id, kind, repo_full_name, repo_url, github_username, org, status, error")
    .eq("student_id", accountId)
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

/**
 * After an admin CHANGES a student's GitHub username (core/accounts.updateAccount
 * calls this — the only legal change path): flip every 'invited' cw_repos row
 * to 'error' ("github username changed — re-provision") so the admin re-runs
 * provisioning for the new account, then best-effort revoke the OLD username's
 * access on each repo (pending invitation + collaborator). The row flips are
 * durable (DB errors throw); the GitHub revokes never block (revokeRepoAccess
 * swallows failures — the error rows already say what to do).
 */
export async function repairReposForUsernameChange(
  accountId: string,
  oldUsername: string
): Promise<void> {
  const affected = (await listReposForStudent(accountId)).filter(
    (r) => r.status === "invited"
  );
  if (affected.length === 0) return;

  const db = getServiceClient();
  for (const row of affected) {
    const { error } = await db
      .from("cw_repos")
      .update({
        status: "error",
        error: `github username changed from ${oldUsername} — re-provision`,
        updated_at: new Date().toISOString(),
      })
      .eq("student_id", accountId)
      .eq("kind", row.kind);
    if (error) throw new Error(error.message);
  }

  if (!githubConfigured()) return; // rows flipped; nothing to revoke without a token
  for (const row of affected) {
    const [owner, repo] = row.repo_full_name.split("/");
    if (owner && repo) await revokeRepoAccess({ owner, repo }, oldUsername);
  }
}

/** Every provisioned repo for a student (feeds /me's Repos section, phase 6). */
export async function listReposForStudent(accountId: string): Promise<RepoRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("cw_repos")
    .select("student_id, kind, repo_full_name, repo_url, github_username, org, status, error")
    .eq("student_id", accountId)
    .order("kind", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as RepoRow[];
}

// ---------------------------------------------------------------------------
// Org resolution: student → section → instructors.github_org. STRICT.
// ---------------------------------------------------------------------------

/**
 * The provisioning org for a section (instructors.github_org via the section's
 * instructor). STRICT: there is no default org — a missing section, a failed
 * lookup, or an instructor without github_org THROWS a descriptive error, so
 * a student repo can never be silently created in the wrong org. provisionRepo
 * records the message as a cw_repos error row.
 */
export async function resolveOrgForSection(sectionId: string | null): Promise<string> {
  const fail = (reason: string): never => {
    throw new Error(
      `could not resolve GitHub org for section ${sectionId ?? "(none)"}: ${reason}`
    );
  };
  if (!sectionId) fail("student has no section");
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("id, instructors(id, github_org)")
    .eq("id", sectionId)
    .maybeSingle();
  if (error) fail(`section lookup failed (${error.message})`);
  const row = data as unknown as {
    instructors: { id: string; github_org: string | null } | null;
  } | null;
  if (!row) fail("unknown section");
  if (!row!.instructors) fail("section has no instructor (debug/shared section)");
  const { id: instructorId, github_org } = row!.instructors!;
  if (!github_org) fail(`instructor ${instructorId} has no github_org`);
  return github_org!;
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
  /** Machine code: not_configured | not_provisionable | no_github | org_error | github_error */
  error?: string;
}

/** Load the provisioning view of a student (github_username isn't on AccountIdentity). */
export async function getProvisionableStudent(
  accountId: string
): Promise<ProvisionableStudent | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .select("id, name, email, section_id, github_username, preview_owner")
    .eq("id", accountId)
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

  // Per-instructor org, resolved from the student's section. STRICT — a
  // resolution failure is recorded as an error row (clear human message, e.g.
  // "could not resolve GitHub org for section 16313: instructor ya has no
  // github_org") instead of provisioning into a default org.
  let org: string;
  try {
    org = await resolveOrgForSection(student.section_id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[provision] ${student.email}:`, msg);
    await upsertRepo({
      student_id: student.id,
      kind,
      repo_full_name: existing?.repo_full_name ?? "",
      repo_url: existing?.repo_url ?? "",
      org: null,
      github_username: student.github_username,
      status: "error",
      error: msg.slice(0, 500),
    });
    return { status: "error", repo_url: null, repo_full_name: null, org: null, error: "org_error" };
  }

  const owner = repoOwner(org);
  const repo = studentRepoName(kind, uscId(student.email));
  const coords = { owner, repo };
  const repo_full_name = `${owner}/${repo}`;
  const repo_url = htmlUrl(coords);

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
