import crypto from "node:crypto";
import { getServiceClient } from "../db";

// THE identity layer (consolidation plan §4). One home for: code minting, code
// login, email+GitHub login (phase-1 only), and THE one signup function. Ported
// from practice_quiz_demo attempt.ts (identity half) + codes.ts and
// course_website students.ts / codes.ts / validate.ts / github.ts.
//
// Security notes (plan §3):
// - signupStudent REJECTS an already-registered email. The legacy
//   silently-relink-GitHub-on-re-signup behavior is DELETED — it enabled account
//   takeover (attacker submits victim's email + own GitHub, then "recovers" with
//   that pair). GitHub username changes are admin-only (roster editor).
// - resolveStudentByEmailGithub works ONLY while the student's section has
//   enrollment_open = true; once the roster locks it returns a distinct
//   "roster_locked" result (code-only sign-in from then on).

export interface StudentIdentity {
  access_code_id: string;
  student_id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  active_module_id: string | null; // section's current quiz (pinned module wins)
  /** True for the two instructor preview students (students.preview_owner
   *  IS NOT NULL). Counted NOWHERE; dashboards mark them "(preview)". */
  is_preview: boolean;
}

// ---------------------------------------------------------------------------
// Validation + normalization helpers.
// ---------------------------------------------------------------------------

// GitHub usernames: 1–39 chars, alphanumeric or single hyphens, no leading/
// trailing hyphen. (GitHub's own rule; ported from course_website validate.ts.)
export const GH_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

// USC email only — this is what ties a record to a real student.
export const USC_EMAIL_RE = /^[^@\s]+@(?:[a-z0-9-]+\.)*usc\.edu$/;

/** Lowercased + trimmed — the canonical email form stored and compared. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Normalize what week-1 students actually paste into a bare GitHub username:
 * trim, pull the username out of a profile URL ("https://github.com/foo",
 * with/without scheme/www, trailing slash/path/query), and strip a leading
 * '@'. Case preserved. Validity stays GH_RE's call — an email or other
 * garbage passes through unchanged and fails there (bad_github).
 */
export function normalizeGithub(raw: string): string {
  let s = raw.trim();
  const url = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)/i);
  if (url) s = url[1];
  return s.replace(/^@/, "");
}

/**
 * Student id for repo names = the USC email local-part (before the @),
 * lowercased and made repo-name-safe (any run of non [a-z0-9] becomes a single
 * hyphen). "John.Doe@usc.edu" -> "john-doe". Stable per-student key, independent
 * of their GitHub username. Ported from course_website/lib/github.ts.
 */
export function uscId(email: string): string {
  const local = email.split("@")[0] ?? "";
  return local
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ---------------------------------------------------------------------------
// Access codes: 8 chars from an unambiguous alphabet (no 0/O/1/I, also dropping
// L/U). Crockford-flavoured. Uniqueness is enforced by a DB unique constraint;
// callers retry on the (rare) collision.
// ---------------------------------------------------------------------------

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"; // 30 symbols
const CODE_LENGTH = 8;

export function generateCode(): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return out;
}

interface CodeRow {
  id: string;
  code: string;
}

/**
 * Return the student's existing access-code row, or mint one if they have none.
 * Idempotent: one code per student (access_codes.student_id is unique).
 */
async function ensureCodeRow(studentId: string): Promise<CodeRow> {
  const db = getServiceClient();
  const { data: existing } = await db
    .from("access_codes")
    .select("id, code")
    .eq("student_id", studentId)
    .maybeSingle();
  if (existing) return existing as CodeRow;

  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateCode();
    const { data, error } = await db
      .from("access_codes")
      .insert({ student_id: studentId, code })
      .select("id, code")
      .maybeSingle();
    if (!error && data) return data as CodeRow;
    if (error) {
      // A concurrent insert may have created this student's code (duplicate on
      // student_id) — re-read before deciding. A code-value collision falls
      // through to retry with a fresh code.
      const { data: now } = await db
        .from("access_codes")
        .select("id, code")
        .eq("student_id", studentId)
        .maybeSingle();
      if (now) return now as CodeRow;
      if (!`${error.message}`.toLowerCase().includes("duplicate")) throw error;
    }
  }
  throw new Error("could not mint a unique code after retries");
}

/** Mint (or return the existing) single personal code for a student. */
export async function ensurePersonalCode(studentId: string): Promise<string> {
  return (await ensureCodeRow(studentId)).code;
}

/**
 * Fetch the raw access-code string for an access_code_id. Used ONLY to show a
 * signed-in student their OWN code (GET /api/auth/my-code reads their session
 * cookie → id → code). Never a lookup keyed by anything a stranger controls.
 */
export async function getCodeById(accessCodeId: string): Promise<string | null> {
  const db = getServiceClient();
  const id = accessCodeId.trim();
  if (!id) return null;
  const { data, error } = await db
    .from("access_codes")
    .select("code")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data?.code as string | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Identity resolution (code login + session refresh).
// ---------------------------------------------------------------------------

const IDENTITY_SELECT =
  "id, students(id, name, email, section_id, pinned_module_id, preview_owner, sections(current_module_id))";

interface IdentityJoinRow {
  id: string;
  students: {
    id: string;
    name: string;
    email: string | null;
    section_id: string | null;
    pinned_module_id: string | null;
    preview_owner: string | null;
    sections: { current_module_id: string | null } | null;
  } | null;
}

function toIdentity(row: IdentityJoinRow): StudentIdentity | null {
  if (!row.students) return null;
  const s = row.students;
  return {
    access_code_id: row.id,
    student_id: s.id,
    name: s.name,
    email: s.email ?? null,
    section_id: s.section_id,
    active_module_id: s.pinned_module_id ?? s.sections?.current_module_id ?? null,
    is_preview: (s.preview_owner ?? null) !== null,
  };
}

/** Run the single login query for a code. Returns null for an unknown code. */
export async function resolveStudentByCode(
  code: string
): Promise<StudentIdentity | null> {
  const db = getServiceClient();
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return null;

  const { data, error } = await db
    .from("access_codes")
    .select(IDENTITY_SELECT)
    .eq("code", trimmed)
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as IdentityJoinRow | null;
  return row ? toIdentity(row) : null;
}

/**
 * Resolve a student from an access_code_id (the session cookie carries only the
 * id, never the raw code). Returns null for an unknown id.
 */
export async function resolveStudentById(
  accessCodeId: string
): Promise<StudentIdentity | null> {
  const db = getServiceClient();
  const id = accessCodeId.trim();
  if (!id) return null;

  const { data, error } = await db
    .from("access_codes")
    .select(IDENTITY_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as IdentityJoinRow | null;
  return row ? toIdentity(row) : null;
}

// ---------------------------------------------------------------------------
// Email + GitHub sign-in (phase-1 only — dies when the roster locks).
// ---------------------------------------------------------------------------

export type EmailGithubResult =
  | { status: "ok"; identity: StudentIdentity }
  | { status: "not_found" }
  | { status: "roster_locked" };

interface StudentEmailJoinRow {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  github_username: string | null;
  pinned_module_id: string | null;
  preview_owner: string | null;
  sections: { enrollment_open: boolean | null; current_module_id: string | null } | null;
}

/**
 * Lost-code recovery: normalized exact-match on USC email + GitHub username.
 * Works ONLY while the student's section has enrollment_open = true; once the
 * roster locks (or the student has no open section) returns "roster_locked" so
 * the API can answer "Rosters are final — check your email for your access
 * code, or ask your instructor."
 */
export async function resolveStudentByEmailGithub(
  emailRaw: string,
  githubRaw: string
): Promise<EmailGithubResult> {
  const email = normalizeEmail(emailRaw);
  const github = normalizeGithub(githubRaw);
  if (!email || !github) return { status: "not_found" };

  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select(
      "id, name, email, section_id, github_username, pinned_module_id, preview_owner, sections(enrollment_open, current_module_id)"
    )
    .eq("email", email)
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as StudentEmailJoinRow | null;
  if (!row) return { status: "not_found" };

  // ASSERT: email+GitHub recovery must NEVER resolve a preview student. Their
  // email is NULL by construction (so the .eq above can't match), but this
  // guard makes the invariant explicit rather than incidental.
  if (row.preview_owner !== null && row.preview_owner !== undefined) {
    return { status: "not_found" };
  }

  // Phase gate FIRST: once the roster locks, this path "stops working" (§3) —
  // the answer is roster_locked regardless of the GitHub half, so a locked
  // roster never confirms whether an email+GitHub pair is valid.
  if (!row.sections || row.sections.enrollment_open !== true) {
    return { status: "roster_locked" };
  }

  // Exact match on the linked GitHub username (GitHub treats usernames as
  // case-insensitive, so compare lowercased).
  if (!row.github_username || row.github_username.toLowerCase() !== github.toLowerCase()) {
    return { status: "not_found" };
  }

  const codeRow = await ensureCodeRow(row.id);
  return {
    status: "ok",
    identity: {
      access_code_id: codeRow.id,
      student_id: row.id,
      name: row.name,
      email: row.email ?? null,
      section_id: row.section_id,
      active_module_id:
        row.pinned_module_id ?? row.sections.current_module_id ?? null,
      is_preview: false, // guarded above — a preview row never reaches here
    },
  };
}

// ---------------------------------------------------------------------------
// THE one signup function (plan §3 — the signup seam).
// ---------------------------------------------------------------------------

export interface SignupInput {
  name?: unknown;
  email?: unknown;
  section_id?: unknown;
  github_username?: unknown;
}

export type SignupErrorCode =
  | "bad_name"
  | "bad_email"
  | "bad_github"
  | "bad_section"
  | "enrollment_closed"
  | "email_exists"
  | "github_taken";

export type SignupResult =
  | { ok: true; identity: StudentIdentity; code: string }
  | { ok: false; error: SignupErrorCode };

interface SectionGateRow {
  id: string;
  enrollment_open: boolean | null;
  current_module_id: string | null;
  is_real: boolean | null;
}

/**
 * Create a student + mint their code. THE one signup function — both the inline
 * sign-in card and the /setup completion step call exactly this (the latter
 * additionally triggers provisioning). An already-registered email is REJECTED;
 * there is no relink path here by design.
 */
export async function signupStudent(input: SignupInput): Promise<SignupResult> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email =
    typeof input.email === "string" ? normalizeEmail(input.email) : "";
  const sectionId =
    typeof input.section_id === "string" ? input.section_id.trim() : "";
  const github =
    typeof input.github_username === "string"
      ? normalizeGithub(input.github_username)
      : "";

  if (name.length < 2 || name.length > 80) return { ok: false, error: "bad_name" };
  if (!USC_EMAIL_RE.test(email)) return { ok: false, error: "bad_email" };
  if (!GH_RE.test(github)) return { ok: false, error: "bad_github" };
  if (!sectionId) return { ok: false, error: "bad_section" };

  const db = getServiceClient();

  // Section must be a REAL section (self-signup never lands in the debug bucket)
  // and must still be enrolling (phase 1).
  const { data: sectionData, error: sErr } = await db
    .from("sections")
    .select("id, enrollment_open, current_module_id, is_real")
    .eq("id", sectionId)
    .maybeSingle();
  if (sErr) throw sErr;
  const section = sectionData as unknown as SectionGateRow | null;
  if (!section || section.is_real !== true) return { ok: false, error: "bad_section" };
  if (section.enrollment_open !== true) return { ok: false, error: "enrollment_closed" };

  // Email existence check (normalized). Rejected — never a silent relink.
  const { data: existing, error: eErr } = await db
    .from("students")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (eErr) throw eErr;
  if (existing) return { ok: false, error: "email_exists" };

  // Plain INSERT (not upsert) so a lost race on email also rejects.
  const { data: created, error: iErr } = await db
    .from("students")
    .insert({ name, email, section_id: sectionId, github_username: github })
    .select("id, name, email, section_id")
    .single();
  if (iErr) {
    const details = `${iErr.message ?? ""} ${
      (iErr as { details?: string }).details ?? ""
    }`;
    if ((iErr as { code?: string }).code === "23505") {
      if (/students_github_idx|github/i.test(details)) {
        return { ok: false, error: "github_taken" };
      }
      return { ok: false, error: "email_exists" };
    }
    throw iErr;
  }

  const student = created as { id: string; name: string; email: string; section_id: string };
  const codeRow = await ensureCodeRow(student.id);

  return {
    ok: true,
    code: codeRow.code,
    identity: {
      access_code_id: codeRow.id,
      student_id: student.id,
      name: student.name,
      email: student.email,
      section_id: student.section_id,
      active_module_id: section.current_module_id ?? null,
      // Signup can never create/match a preview student: the insert never sets
      // preview_owner, and the email-existence check can't collide with a
      // preview row (their email is NULL; a non-empty email never matches).
      is_preview: false,
    },
  };
}
