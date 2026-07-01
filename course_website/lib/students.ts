// Data access for the shared `students` roster (name / email / section /
// github_username) and this site's own `cw_repos` bookkeeping table. Server only.

import { getServiceClient } from "@/lib/supabase";
import type { ProfileInput } from "@/lib/validate";

/** Repo "kind" so the same table can hold future per-quiz repos too. */
export const ONBOARDING_KIND = "01-onboarding";

/**
 * Thrown when a submitted GitHub username is already linked to a DIFFERENT student
 * (Postgres unique violation on `students_github_idx`). The profile route maps this
 * to a friendly 400 (`github_taken`) instead of leaking a raw 500. `lower(github)`
 * is the unique key, so casing doesn't dodge it.
 */
export class GithubTakenError extends Error {
  constructor() {
    super("github_taken");
    this.name = "GithubTakenError";
  }
}

export interface StudentRow {
  id: string;
  name: string;
  email: string;
  section_id: string | null; // opaque section_id (§1: ids are opaque strings)
  github_username: string | null;
}

export interface RepoRow {
  student_id: string;
  kind: string;
  repo_full_name: string;
  repo_url: string;
  github_username: string;
  org: string | null; // resolved provisioning org (§2.5), null pre-resolve
  status: string; // pending | invited | error
  error: string | null;
  updated_at?: string;
}

/**
 * Insert or update a student by email. Returns the stored row plus whether this
 * request NEWLY created the student (email not previously in DB) vs relinked an
 * existing one — the caller uses `created` to decide whether to surface the
 * access code (S1: the credential is only ever returned on a fresh registration).
 *
 * New-vs-existing split (§3.1b): a NEW email is created with its self-selected
 * `section_id` (already gated to an open section by validateProfile). An EXISTING
 * (email-matched) student keeps their current/roster-assigned `section_id` — the
 * submitted section is ignored — while name/github are (re)linked freely.
 */
export async function upsertProfile(
  p: ProfileInput,
  existing: StudentRow | null
): Promise<{ row: StudentRow; created: boolean }> {
  const db = getServiceClient();
  const created = existing === null;
  // Existing students keep their section; new signups take the (gated) choice.
  const section_id = existing ? existing.section_id : p.section;
  // S4 (relink audit, H2 partial): if an existing student's linked GitHub account
  // changes to a DIFFERENT value, leave a trace — this is a possible account
  // takeover (the setup site is unauthenticated, so anyone who knows an email can
  // relink it to their own GitHub). Full ownership auth is deferred.
  // TODO: setup site has no auth; relink cannot prove email ownership.
  if (existing && existing.github_username && existing.github_username !== p.github_username) {
    console.warn(
      `[relink] github_username changed for ${existing.email}: ${existing.github_username} -> ${p.github_username}`
    );
  }
  const { data, error } = await db
    .from("students")
    .upsert(
      { name: p.name, email: p.email, section_id, github_username: p.github_username },
      { onConflict: "email" }
    )
    .select("id, name, email, section_id, github_username")
    .single();
  if (error) {
    // Duplicate GitHub username → someone else already linked it. Detect the unique
    // violation (SQLSTATE 23505 on students_github_idx) and raise a typed error the
    // route turns into a 400, rather than an unhandled 500. The normal onConflict:
    // "email" update path (same email re-submitting) never hits this.
    const details = `${error.message ?? ""} ${error.details ?? ""}`;
    if (error.code === "23505" && /students_github_idx|github/i.test(details)) {
      throw new GithubTakenError();
    }
    throw new Error(error.message);
  }
  return { row: data as StudentRow, created };
}

export async function getStudentByEmail(email: string): Promise<StudentRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select("id, name, email, section_id, github_username")
    .eq("email", email.toLowerCase())
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as StudentRow) ?? null;
}

export async function getRepo(studentId: string, kind = ONBOARDING_KIND): Promise<RepoRow | null> {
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

/** Students who have a github_username but no successfully-provisioned repo yet. */
export async function listUnprovisioned(kind = ONBOARDING_KIND): Promise<StudentRow[]> {
  const db = getServiceClient();
  const { data: students, error } = await db
    .from("students")
    .select("id, name, email, section_id, github_username")
    .not("github_username", "is", null);
  if (error) throw new Error(error.message);

  const { data: repos, error: rErr } = await db
    .from("cw_repos")
    .select("student_id, status")
    .eq("kind", kind);
  if (rErr) throw new Error(rErr.message);

  const done = new Set((repos ?? []).filter((r) => r.status === "invited").map((r) => r.student_id));
  return (students as StudentRow[]).filter((s) => s.github_username && !done.has(s.id));
}
