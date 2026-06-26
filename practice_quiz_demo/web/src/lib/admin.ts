import { getServiceClient } from "./supabase";
import { ensurePersonalCode, getModuleById } from "./attempt";
import { slugForQuiz } from "./quizzes";
import {
  REAL_SECTIONS,
  pacificWallClock,
  type RealSectionId,
} from "@/data/schedule";
import { getScheduleRows, resolveActiveQuizFromEntries } from "./schedule-db";

// Admin-side DB helpers (v2): roster with sections, one personal code each, the
// section switcher (set/advance current quiz), schedule-driven auto-advance, and
// per-quiz progress. Debug students live in section 'debug' (is_real=false) and
// are excluded from every roster/progress query.

export interface StudentRow {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  code: string | null;
}

/** Upsert one student (by email when present). Returns the row. */
export async function addStudent(
  name: string,
  email: string | null,
  sectionId: string | null
): Promise<{ id: string }> {
  const db = getServiceClient();
  const payload = { name, email, section_id: sectionId };
  // Email is the natural key when present; otherwise insert a fresh row.
  const q = email
    ? db.from("students").upsert(payload, { onConflict: "email" })
    : db.from("students").insert(payload);
  const { data, error } = await q.select("id").single();
  if (error) throw error;
  return data as { id: string };
}

/** List the real roster (excludes debug), with each student's single code. */
export async function listStudents(): Promise<StudentRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select("id, name, email, section_id, sections!inner(is_real), access_codes(code)")
    .eq("sections.is_real", true)
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((s) => {
    const codes = (s as unknown as { access_codes: { code: string }[] | null }).access_codes;
    return {
      id: s.id as string,
      name: s.name as string,
      email: (s.email as string | null) ?? null,
      section_id: (s.section_id as string | null) ?? null,
      code: codes && codes.length > 0 ? codes[0].code : null,
    };
  });
}

/** Mint (or return existing) one personal code per given student. */
export async function generateCodes(
  studentIds: string[]
): Promise<{ student_id: string; code: string }[]> {
  const out: { student_id: string; code: string }[] = [];
  for (const id of studentIds) {
    out.push({ student_id: id, code: await ensurePersonalCode(id) });
  }
  return out;
}

export interface RosterCsvRow {
  name: string;
  email: string | null;
  section: string; // 'mon_wed' | 'tue_thu'
}

/** Import a validated roster: upsert each student + mint a code. */
export async function importRoster(
  rows: RosterCsvRow[]
): Promise<{ name: string; email: string | null; section: string; code: string }[]> {
  const out: { name: string; email: string | null; section: string; code: string }[] = [];
  for (const r of rows) {
    const { id } = await addStudent(r.name, r.email, r.section);
    const code = await ensurePersonalCode(id);
    out.push({ ...r, code });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sections + the switcher.
// ---------------------------------------------------------------------------
export interface SectionRow {
  id: string;
  label: string;
  is_real: boolean;
  current_quiz_number: number | null;
  current_slug: string | null;
}

export async function listSections(): Promise<SectionRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("id, label, is_real, modules(quiz_number, slug)")
    .order("id", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((s) => {
    const m = (s as unknown as { modules: { quiz_number: number; slug: string } | null }).modules;
    return {
      id: s.id as string,
      label: s.label as string,
      is_real: s.is_real as boolean,
      current_quiz_number: m?.quiz_number ?? null,
      current_slug: m?.slug ?? null,
    };
  });
}

/** Set a section's current quiz by quiz number (the one UPDATE). */
export async function setSectionQuiz(
  sectionId: string,
  quizNumber: number
): Promise<{ ok: boolean; error?: string }> {
  const db = getServiceClient();
  const { data: mod, error: mErr } = await db
    .from("modules")
    .select("id")
    .eq("quiz_number", quizNumber)
    .maybeSingle();
  if (mErr) throw mErr;
  if (!mod) return { ok: false, error: "unknown_quiz" };

  const { error } = await db
    .from("sections")
    .update({ current_module_id: mod.id, updated_at: new Date().toISOString() })
    .eq("id", sectionId);
  if (error) throw error;
  return { ok: true };
}

/**
 * Schedule-driven auto-advance: for each real section, compute the quiz it should
 * be on now and move it forward if it is behind. Forward-only (never rewinds).
 * Returns the sections it changed. Used by the cron route.
 */
export async function advanceSectionsBySchedule(
  now: Date = new Date()
): Promise<{ section: RealSectionId; from: number | null; to: number }[]> {
  const sections = await listSections();
  const bySectionId = new Map(sections.map((s) => [s.id, s]));
  const changed: { section: RealSectionId; from: number | null; to: number }[] = [];

  // Read the DB schedule once (falls back to the code SCHEDULE per empty section).
  const schedule = await getScheduleRows();
  const nowPacific = pacificWallClock(now);
  for (const sectionId of REAL_SECTIONS) {
    const target = resolveActiveQuizFromEntries(schedule[sectionId], nowPacific);
    const current = bySectionId.get(sectionId)?.current_quiz_number ?? null;
    if (current === null || current < target) {
      const r = await setSectionQuiz(sectionId, target);
      if (r.ok) changed.push({ section: sectionId, from: current, to: target });
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Per-quiz progress (real students only).
// ---------------------------------------------------------------------------
export type ProgressStatus = "not_started" | "behind" | "done";

export interface ProgressRow {
  student_id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  code: string | null;
  homework_committed: number;
  pool_committed: number;
  required_count: number;
  last_activity: string | null;
  status: ProgressStatus;
}

/** Progress for one quiz (by quiz number), optionally filtered to a section. */
export async function getQuizProgress(
  quizNumber: number,
  sectionFilter?: string
): Promise<ProgressRow[]> {
  const db = getServiceClient();
  const slug = slugForQuiz(quizNumber);
  const { data: mod, error: mErr } = await db
    .from("modules")
    .select("id, required_count")
    .eq("quiz_number", quizNumber)
    .maybeSingle();
  if (mErr) throw mErr;
  if (!mod) return [];
  const moduleId = mod.id as string;
  const requiredCount = mod.required_count as number;

  // Real students (optionally one section).
  let sq = db
    .from("students")
    .select("id, name, email, section_id, sections!inner(is_real), access_codes(code)")
    .eq("sections.is_real", true);
  if (sectionFilter) sq = sq.eq("section_id", sectionFilter);
  const { data: students, error: sErr } = await sq.order("name", { ascending: true });
  if (sErr) throw sErr;

  const studentIds = (students ?? []).map((s) => s.id as string);
  if (studentIds.length === 0) return [];

  // Their attempts for this quiz.
  const { data: attempts, error: aErr } = await db
    .from("attempts")
    .select("id, student_id")
    .eq("module_id", moduleId)
    .in("student_id", studentIds);
  if (aErr) throw aErr;
  const attemptByStudent = new Map(
    (attempts ?? []).map((a) => [a.student_id as string, a.id as string])
  );
  const attemptIds = (attempts ?? []).map((a) => a.id as string);

  // Committed items for those attempts.
  const homeworkByAttempt = new Map<string, number>();
  const poolByAttempt = new Map<string, number>();
  const lastByAttempt = new Map<string, string>();
  if (attemptIds.length > 0) {
    const { data: items, error: iErr } = await db
      .from("attempt_items")
      .select("attempt_id, order_index, is_committed, committed_at")
      .in("attempt_id", attemptIds)
      .eq("is_committed", true);
    if (iErr) throw iErr;
    for (const it of items ?? []) {
      const aid = it.attempt_id as string;
      poolByAttempt.set(aid, (poolByAttempt.get(aid) ?? 0) + 1);
      if ((it.order_index as number) < requiredCount) {
        homeworkByAttempt.set(aid, (homeworkByAttempt.get(aid) ?? 0) + 1);
      }
      const ca = it.committed_at as string | null;
      if (ca && (!lastByAttempt.get(aid) || ca > lastByAttempt.get(aid)!)) {
        lastByAttempt.set(aid, ca);
      }
    }
  }

  return (students ?? []).map((s) => {
    const sid = s.id as string;
    const attemptId = attemptByStudent.get(sid);
    const homework = attemptId ? homeworkByAttempt.get(attemptId) ?? 0 : 0;
    const pool = attemptId ? poolByAttempt.get(attemptId) ?? 0 : 0;
    const last = attemptId ? lastByAttempt.get(attemptId) ?? null : null;
    const codes = (s as unknown as { access_codes: { code: string }[] | null }).access_codes;
    const status: ProgressStatus =
      !attemptId || pool === 0 ? "not_started" : homework >= requiredCount ? "done" : "behind";
    return {
      student_id: sid,
      name: s.name as string,
      email: (s.email as string | null) ?? null,
      section_id: (s.section_id as string | null) ?? null,
      code: codes && codes.length > 0 ? codes[0].code : null,
      homework_committed: homework,
      pool_committed: pool,
      required_count: requiredCount,
      last_activity: last,
      status,
    };
  });
}
