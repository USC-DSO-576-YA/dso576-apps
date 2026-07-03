// Unified professor-admin roster for the setup site. Reads the shared core
// (students / access_codes / sections / instructors) and this site's cw_repos
// DIRECTLY from the shared Supabase project, and folds in a PARTICIPATION SUMMARY
// from both student apps: the quiz app (attempts / attempt_items) and the
// in-class app (icw_submissions / icw_sessions). Response CONTENT is never read —
// only counts, timestamps, and the current step. All reads/writes are scoped to
// the caller's AdminScope (a scoped instructor sees only their sections ∪ the
// shared null-instructor bucket). Server-only (service-role key).

import { getServiceClient } from "@/lib/supabase";
import { GithubTakenError, ONBOARDING_KIND } from "@/lib/students";
import { SUPER_ADMIN, isInScope, type AdminScope } from "@/lib/adminScope";
import { ensureCode } from "@/lib/codes";

export interface RosterRow {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  section_label: string | null;
  instructor_id: string | null;
  instructor_name: string | null;
  on_roster: boolean;
  created_at: string | null;
  code: string | null;
  // GitHub / provisioning (this site's data).
  github_username: string | null;
  repo_status: string | null; // pending | invited | error
  repo_url: string | null;
  repo_full_name: string | null;
  repo_org: string | null;
  // Participation summary — quiz app.
  current_quiz_number: number | null; // the section's current quiz
  quiz_committed: number | null; // committed items on the current quiz
  quiz_last_activity: string | null; // last committed_at across all quizzes
  // Participation summary — in-class app.
  inclass_question: string | null; // title of their latest in-class question
  inclass_submitted: boolean; // finalized that latest submission?
  inclass_last_activity: string | null; // last updated_at
  // Rollup.
  last_active: string | null; // max(quiz_last_activity, inclass_last_activity)
}

/** Section metadata used for labels + scope + "current quiz". */
interface SectionMeta {
  id: string;
  label: string;
  is_real: boolean;
  instructor_id: string | null;
  current_quiz_number: number | null;
}

function maxIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

/**
 * Extract the access code from a nested `access_codes(code)` embed. Because
 * access_codes.student_id is UNIQUE, PostgREST resolves this as a to-ONE embed and
 * returns a single object `{ code }` — NOT an array. Handle both shapes so an
 * existing code is always shown (was previously treated as an array → always null).
 */
function embeddedCode(raw: unknown): string | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return (raw[0] as { code?: string } | undefined)?.code ?? null;
  return (raw as { code?: string }).code ?? null;
}

/** Load section metadata (id → {label, is_real, instructor, current quiz #}). */
async function loadSectionMeta(): Promise<Map<string, SectionMeta>> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("id, label, is_real, instructor_id, modules(quiz_number)");
  if (error) throw error;
  const out = new Map<string, SectionMeta>();
  for (const s of data ?? []) {
    const mod = (s as unknown as { modules: { quiz_number: number } | null }).modules;
    out.set(s.id as string, {
      id: s.id as string,
      label: (s.label as string | null) ?? (s.id as string),
      is_real: (s.is_real as boolean | null) ?? true,
      instructor_id: (s.instructor_id as string | null) ?? null,
      current_quiz_number: mod?.quiz_number ?? null,
    });
  }
  return out;
}

/**
 * The full roster (real sections only), filtered to `scope`, each row enriched
 * with access code, GitHub/repo state, and the cross-app participation summary.
 */
export async function listRoster(scope: AdminScope = SUPER_ADMIN): Promise<RosterRow[]> {
  const db = getServiceClient();
  const sectionMeta = await loadSectionMeta();

  // Instructor names.
  const { data: instructors, error: iErr } = await db.from("instructors").select("id, name");
  if (iErr) throw iErr;
  const instructorName = new Map<string, string>(
    (instructors ?? []).map((i) => [i.id as string, i.name as string])
  );

  // Students + their single access code. Real sections + scope filtered below.
  const { data: students, error: sErr } = await db
    .from("students")
    .select("id, name, email, section_id, github_username, on_roster, created_at, access_codes(code)")
    .order("name", { ascending: true });
  if (sErr) throw sErr;

  const inScope = (students ?? []).filter((s) => {
    const meta = sectionMeta.get((s.section_id as string | null) ?? "");
    if (!meta || !meta.is_real) return false; // hide debug / unsectioned
    return isInScope(scope, { instructor_id: meta.instructor_id });
  });
  const studentIds = inScope.map((s) => s.id as string);
  if (studentIds.length === 0) return [];

  // cw_repos (onboarding kind) for these students.
  const { data: repos } = await db
    .from("cw_repos")
    .select("student_id, status, repo_url, repo_full_name, org")
    .eq("kind", ONBOARDING_KIND)
    .in("student_id", studentIds);
  const repoByStudent = new Map(
    (repos ?? []).map((r) => [r.student_id as string, r])
  );

  const [quiz, inclass] = await Promise.all([
    loadQuizParticipation(studentIds),
    loadInClassParticipation(studentIds),
  ]);

  return inScope.map((s) => {
    const sid = s.id as string;
    const meta = sectionMeta.get((s.section_id as string | null) ?? "");
    const code = embeddedCode((s as { access_codes?: unknown }).access_codes);
    const repo = repoByStudent.get(sid);
    const q = quiz.get(sid);
    const ic = inclass.get(sid);
    const currentQuiz = meta?.current_quiz_number ?? null;
    return {
      id: sid,
      name: s.name as string,
      email: (s.email as string | null) ?? null,
      section_id: (s.section_id as string | null) ?? null,
      section_label: meta?.label ?? null,
      instructor_id: meta?.instructor_id ?? null,
      instructor_name: meta?.instructor_id ? instructorName.get(meta.instructor_id) ?? null : null,
      on_roster: (s.on_roster as boolean | null) ?? true,
      created_at: (s.created_at as string | null) ?? null,
      code,
      github_username: (s.github_username as string | null) ?? null,
      repo_status: (repo?.status as string | null) ?? null,
      repo_url: (repo?.repo_url as string | null) ?? null,
      repo_full_name: (repo?.repo_full_name as string | null) ?? null,
      repo_org: (repo?.org as string | null) ?? null,
      current_quiz_number: currentQuiz,
      quiz_committed:
        q && currentQuiz != null ? q.committedByQuiz.get(currentQuiz) ?? 0 : null,
      quiz_last_activity: q?.lastActivity ?? null,
      inclass_question: ic?.question ?? null,
      inclass_submitted: ic?.submitted ?? false,
      inclass_last_activity: ic?.lastActivity ?? null,
      last_active: maxIso(q?.lastActivity ?? null, ic?.lastActivity ?? null),
    };
  });
}

interface QuizPart {
  lastActivity: string | null;
  committedByQuiz: Map<number, number>; // quiz_number -> committed item count
}

/** Per-student quiz participation: last committed_at + committed counts per quiz. */
async function loadQuizParticipation(studentIds: string[]): Promise<Map<string, QuizPart>> {
  const db = getServiceClient();
  const out = new Map<string, QuizPart>();
  if (studentIds.length === 0) return out;

  const { data: attempts, error: aErr } = await db
    .from("attempts")
    .select("id, student_id, module_id")
    .in("student_id", studentIds);
  if (aErr) throw aErr;
  if (!attempts || attempts.length === 0) return out;

  // module_id -> quiz_number
  const moduleIds = [...new Set(attempts.map((a) => a.module_id as string))];
  const { data: mods } = await db
    .from("modules")
    .select("id, quiz_number")
    .in("id", moduleIds);
  const quizByModule = new Map(
    (mods ?? []).map((m) => [m.id as string, m.quiz_number as number])
  );
  const attemptById = new Map(
    attempts.map((a) => [a.id as string, a as { student_id: string; module_id: string }])
  );

  const attemptIds = attempts.map((a) => a.id as string);
  const { data: items, error: itErr } = await db
    .from("attempt_items")
    .select("attempt_id, committed_at")
    .in("attempt_id", attemptIds)
    .eq("is_committed", true);
  if (itErr) throw itErr;

  for (const it of items ?? []) {
    const attempt = attemptById.get(it.attempt_id as string);
    if (!attempt) continue;
    const sid = attempt.student_id;
    const quizNo = quizByModule.get(attempt.module_id);
    const rec = out.get(sid) ?? { lastActivity: null, committedByQuiz: new Map() };
    const ca = it.committed_at as string | null;
    rec.lastActivity = maxIso(rec.lastActivity, ca);
    if (quizNo != null) rec.committedByQuiz.set(quizNo, (rec.committedByQuiz.get(quizNo) ?? 0) + 1);
    out.set(sid, rec);
  }
  return out;
}

interface InClassPart {
  lastActivity: string | null;
  question: string | null;
  submitted: boolean;
}

/** Per-student in-class participation: latest submission's updated_at, question, finalized? */
async function loadInClassParticipation(studentIds: string[]): Promise<Map<string, InClassPart>> {
  const db = getServiceClient();
  const out = new Map<string, InClassPart>();
  if (studentIds.length === 0) return out;

  // icw_submissions.student_id is a plain text soft-join to students.id.
  const { data: subs, error } = await db
    .from("icw_submissions")
    .select("student_id, session_id, updated_at, submitted_at")
    .in("student_id", studentIds);
  if (error) {
    // In-class tables may be absent in some environments; degrade gracefully.
    console.warn("[adminRoster] in-class participation unavailable:", error.message);
    return out;
  }
  if (!subs || subs.length === 0) return out;

  // Keep only each student's most-recently-updated submission.
  const latest = new Map<string, { session_id: string | null; updated_at: string | null; submitted_at: string | null }>();
  for (const s of subs) {
    const sid = s.student_id as string;
    const prev = latest.get(sid);
    const ua = s.updated_at as string | null;
    if (!prev || maxIso(prev.updated_at, ua) === ua) {
      latest.set(sid, {
        session_id: (s.session_id as string | null) ?? null,
        updated_at: ua,
        submitted_at: (s.submitted_at as string | null) ?? null,
      });
    }
  }

  const sessionIds = [...new Set([...latest.values()].map((v) => v.session_id).filter(Boolean))] as string[];
  const titleBySession = new Map<string, string>();
  if (sessionIds.length > 0) {
    const { data: sessions } = await db
      .from("icw_sessions")
      .select("id, question_title")
      .in("id", sessionIds);
    for (const se of sessions ?? []) {
      titleBySession.set(se.id as string, (se.question_title as string | null) ?? "");
    }
  }

  for (const [sid, v] of latest) {
    out.set(sid, {
      lastActivity: v.updated_at,
      question: v.session_id ? titleBySession.get(v.session_id) ?? null : null,
      submitted: v.submitted_at != null,
    });
  }
  return out;
}

/** Is this student within the caller's scope? (Guards edits + code minting.) */
async function studentInScope(studentId: string, scope: AdminScope): Promise<boolean> {
  if (scope === SUPER_ADMIN) return true;
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select("sections(instructor_id)")
    .eq("id", studentId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;
  const sec = (data as unknown as { sections: { instructor_id: string | null } | null }).sections;
  return isInScope(scope, { instructor_id: sec?.instructor_id ?? null });
}

export interface StudentEdit {
  name?: string;
  email?: string | null;
  github_username?: string | null;
}

/**
 * Correct a student's name / email / GitHub username. Writes the shared students
 * table directly (the setup site is the one app allowed to). Scope-guarded.
 * Throws GithubTakenError if the GitHub username is already linked elsewhere.
 */
export async function updateStudent(
  scope: AdminScope,
  studentId: string,
  edit: StudentEdit
): Promise<RosterRow | null> {
  if (!(await studentInScope(studentId, scope))) return null;
  const db = getServiceClient();

  const patch: Record<string, unknown> = {};
  if (typeof edit.name === "string") patch.name = edit.name.trim();
  if (edit.email !== undefined) {
    const e = typeof edit.email === "string" ? edit.email.trim().toLowerCase() : null;
    patch.email = e && e.length > 0 ? e : null;
  }
  if (edit.github_username !== undefined) {
    const g = typeof edit.github_username === "string" ? edit.github_username.trim() : null;
    patch.github_username = g && g.length > 0 ? g : null;
  }
  if (Object.keys(patch).length === 0) {
    const rows = await listRoster(scope);
    return rows.find((r) => r.id === studentId) ?? null;
  }

  const { error } = await db.from("students").update(patch).eq("id", studentId);
  if (error) {
    const details = `${error.message ?? ""} ${error.details ?? ""}`;
    if (error.code === "23505" && /students_github_idx|github/i.test(details)) {
      throw new GithubTakenError();
    }
    throw new Error(error.message);
  }
  const rows = await listRoster(scope);
  return rows.find((r) => r.id === studentId) ?? null;
}

/** Mint (or return existing) the student's access code, scope-guarded. */
export async function ensureCodeForStudent(
  scope: AdminScope,
  studentId: string
): Promise<string | null> {
  if (!(await studentInScope(studentId, scope))) return null;
  return ensureCode(studentId);
}

// --- CSV ---------------------------------------------------------------------

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_COLUMNS: { header: string; get: (r: RosterRow) => unknown }[] = [
  { header: "name", get: (r) => r.name },
  { header: "email", get: (r) => r.email },
  { header: "section", get: (r) => r.section_label ?? r.section_id },
  { header: "instructor", get: (r) => r.instructor_name ?? r.instructor_id },
  { header: "access_code", get: (r) => r.code },
  { header: "github_username", get: (r) => r.github_username },
  { header: "repo_status", get: (r) => r.repo_status },
  { header: "repo_full_name", get: (r) => r.repo_full_name },
  { header: "repo_url", get: (r) => r.repo_url },
  { header: "repo_org", get: (r) => r.repo_org },
  { header: "on_roster", get: (r) => r.on_roster },
  { header: "current_quiz", get: (r) => r.current_quiz_number },
  { header: "quiz_committed", get: (r) => r.quiz_committed },
  { header: "quiz_last_activity", get: (r) => r.quiz_last_activity },
  { header: "inclass_question", get: (r) => r.inclass_question },
  { header: "inclass_submitted", get: (r) => r.inclass_submitted },
  { header: "inclass_last_activity", get: (r) => r.inclass_last_activity },
  { header: "last_active", get: (r) => r.last_active },
  { header: "created_at", get: (r) => r.created_at },
];

/** Render the roster as CSV (no quiz/in-class response content). */
export function rosterToCsv(rows: RosterRow[]): string {
  const header = CSV_COLUMNS.map((c) => c.header).join(",");
  const body = rows
    .map((r) => CSV_COLUMNS.map((c) => csvCell(c.get(r))).join(","))
    .join("\n");
  return `${header}\n${body}\n`;
}
