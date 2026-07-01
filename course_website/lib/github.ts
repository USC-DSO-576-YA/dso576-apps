// Thin GitHub REST wrapper for provisioning per-student private repos.
// Uses fetch (no Octokit dependency). All calls authenticate with
// GITHUB_PROVISION_TOKEN — a PAT owned by an account that can create repos
// under the target org (USC-DSO-576-PS / USC-DSO-576-YA, resolved PER STUDENT
// from their instructor — §2.5/§3.1), add collaborators, and invite org
// members. Fine-grained PAT scoped to BOTH orgs needs Administration + Contents
// read/write on All repositories AND Organization "Members: read/write"; a
// classic PAT needs `repo` + `admin:org`.

const API = "https://api.github.com";

export interface RepoCoords {
  owner: string; // e.g. USC-DSO-576-PS
  repo: string; // e.g. 01-onboarding-jtrojan
}

/** True when a provisioning token is configured (repo creation is possible). */
export function githubConfigured(): boolean {
  return Boolean(process.env.GITHUB_PROVISION_TOKEN);
}

/**
 * Org that owns a student's repos. Pass the per-instructor org resolved from the
 * student's section (§2.5); falls back to GITHUB_REPO_OWNER, then to the renamed
 * Peng org (USC-DSO-576-PS, no longer the stale ...-Shi).
 */
export function repoOwner(org?: string): string {
  return org?.trim() || process.env.GITHUB_REPO_OWNER?.trim() || "USC-DSO-576-PS";
}

/**
 * "owner/name" of the SINGLE shared template repo students get a private copy of.
 * The template lives in one org; createFromTemplate can generate into a different
 * target org as long as the PAT has access (§3.1 — one template, target varies).
 */
export function templateRepo(): { owner: string; repo: string } {
  const full = process.env.GITHUB_TEMPLATE_REPO?.trim() || "USC-DSO-576-PS/01-onboarding-template";
  const [owner, repo] = full.split("/");
  return { owner, repo };
}

/**
 * Student id = the USC email local-part (before the @), lowercased and made
 * repo-name-safe (any run of non [a-z0-9] becomes a single hyphen). So
 * "John.Doe@usc.edu" -> "john-doe". This is the stable per-student key used in
 * repo names — independent of their GitHub username.
 */
export function uscId(email: string): string {
  const local = email.split("@")[0] ?? "";
  return local
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Per-student repo name: <prefix>-<usc id>, e.g. 01-onboarding-jdoe. */
export function studentRepoName(studentId: string): string {
  const prefix = process.env.GITHUB_REPO_PREFIX?.trim() || "01-onboarding";
  return `${prefix}-${studentId}`;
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
 * Create a private repo for the student from the template repo.
 * The template repo MUST be marked "Template repository" in its settings.
 */
export async function createFromTemplate(target: RepoCoords, description: string): Promise<void> {
  const t = templateRepo();
  const res = await fetch(`${API}/repos/${t.owner}/${t.repo}/generate`, {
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
 * as a member (so they're "part of the organization"). Requires the token's
 * Organization "Members: write" permission (or classic `admin:org`).
 *   200 = membership active/updated, 201 sometimes returned, 404/422 surface.
 * Returns the membership state ("active" once they accept, "pending" until then).
 */
export async function inviteToOrg(org: string, username: string): Promise<"active" | "pending"> {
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
