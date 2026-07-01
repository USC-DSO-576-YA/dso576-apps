import { getServiceClient } from "./supabase";
import { ensurePersonalCode, getModuleById } from "./attempt";
import { slugForQuiz } from "./quizzes";
import { pacificWallClock } from "@/data/schedule";
import { loadRealSections, isInScope, SUPER_ADMIN, type AdminScope } from "./sections";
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
  // R3: normalize the email (lowercase + trim) before the onConflict:"email"
  // upsert, matching every other write path (ensure-code, validate.ts). Without
  // this, "A@usc.edu" and "a@usc.edu" would create duplicate rows.
  const normEmail = email ? email.trim().toLowerCase() : null;
  const payload = { name, email: normEmail, section_id: sectionId };
  // Email is the natural key when present; otherwise insert a fresh row.
  const q = normEmail
    ? db.from("students").upsert(payload, { onConflict: "email" })
    : db.from("students").insert(payload);
  const { data, error } = await q.select("id").single();
  if (error) throw error;
  return data as { id: string };
}

/**
 * List the real roster (excludes debug), with each student's single code.
 * When `scope` is given (and not 'all'), the roster is filtered to the scoped
 * instructor's sections plus the shared bucket (instructor_id IS NULL).
 */
export async function listStudents(scope: AdminScope = SUPER_ADMIN): Promise<StudentRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select(
      "id, name, email, section_id, sections!inner(is_real, instructor_id), access_codes(code)"
    )
    .eq("sections.is_real", true)
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? [])
    .filter((s) => {
      const sec = (s as unknown as { sections: { instructor_id: string | null } | null }).sections;
      return isInScope(scope, { instructor_id: sec?.instructor_id ?? null });
    })
    .map((s) => {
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

/** Mint (or return existing) one personal code per given student, restricted to
 *  the caller's scope (a scoped instructor cannot mint for another's students). */
export async function generateCodes(
  studentIds: string[],
  scope: AdminScope = SUPER_ADMIN
): Promise<{ student_id: string; code: string }[]> {
  const allowed = await filterStudentIdsInScope(studentIds, scope);
  const out: { student_id: string; code: string }[] = [];
  for (const id of allowed) {
    out.push({ student_id: id, code: await ensurePersonalCode(id) });
  }
  return out;
}

/** Keep only the student ids whose section is in the caller's scope. */
async function filterStudentIdsInScope(
  studentIds: string[],
  scope: AdminScope
): Promise<string[]> {
  if (scope === SUPER_ADMIN || studentIds.length === 0) return studentIds;
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select("id, sections(instructor_id)")
    .in("id", studentIds);
  if (error) throw error;
  const inScope = new Set<string>();
  for (const s of data ?? []) {
    const sec = (s as unknown as { sections: { instructor_id: string | null } | null }).sections;
    if (isInScope(scope, { instructor_id: sec?.instructor_id ?? null })) {
      inScope.add(s.id as string);
    }
  }
  return studentIds.filter((id) => inScope.has(id));
}

export interface RosterCsvRow {
  name: string;
  email: string | null;
  section: string; // any real section id (validated against loadRealSections)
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
  instructor_id: string | null;
  enrollment_open: boolean;
  current_quiz_number: number | null;
  current_slug: string | null;
}

export async function listSections(): Promise<SectionRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("id, label, is_real, instructor_id, enrollment_open, modules(quiz_number, slug)")
    .order("id", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((s) => {
    const m = (s as unknown as { modules: { quiz_number: number; slug: string } | null }).modules;
    return {
      id: s.id as string,
      label: s.label as string,
      is_real: s.is_real as boolean,
      instructor_id: (s.instructor_id as string | null) ?? null,
      enrollment_open: (s.enrollment_open as boolean | null) ?? true,
      current_quiz_number: m?.quiz_number ?? null,
      current_slug: m?.slug ?? null,
    };
  });
}

export type QuizChangeTrigger = "cron" | "manual" | "sync";

/**
 * Set a section's current quiz by quiz number. THE single choke point for a quiz
 * change (manual admin + cron). Records a `quiz_change_log` row on a real change
 * (from !== to), threading the trigger + actor for the durable paper trail (§5).
 */
export async function setSectionQuiz(
  sectionId: string,
  quizNumber: number,
  audit: { trigger: QuizChangeTrigger; actor: string | null }
): Promise<{ ok: boolean; error?: string; from?: number | null; to?: number }> {
  const db = getServiceClient();
  const { data: mod, error: mErr } = await db
    .from("modules")
    .select("id, quiz_number")
    .eq("quiz_number", quizNumber)
    .maybeSingle();
  if (mErr) throw mErr;
  if (!mod) return { ok: false, error: "unknown_quiz" };
  const toQuiz = mod.quiz_number as number;

  // Read the current quiz (for from -> to) at the choke point.
  const { data: sec, error: sErr } = await db
    .from("sections")
    .select("id, modules(quiz_number)")
    .eq("id", sectionId)
    .maybeSingle();
  if (sErr) throw sErr;
  if (!sec) return { ok: false, error: "unknown_section" };
  const fromQuiz =
    (sec as unknown as { modules: { quiz_number: number } | null }).modules?.quiz_number ?? null;

  const { error } = await db
    .from("sections")
    .update({ current_module_id: mod.id, updated_at: new Date().toISOString() })
    .eq("id", sectionId);
  if (error) throw error;

  // Paper trail: log only a real change. `trigger` is a reserved word — the
  // column is quoted in the schema; supabase-js sends the key verbatim.
  if (fromQuiz !== toQuiz) {
    const { error: logErr } = await db.from("quiz_change_log").insert({
      section_id: sectionId,
      from_quiz: fromQuiz,
      to_quiz: toQuiz,
      trigger: audit.trigger,
      actor: audit.actor,
    });
    if (logErr) console.error("[quiz_change_log] insert failed:", logErr);
  }
  return { ok: true, from: fromQuiz, to: toQuiz };
}

/** Record the cron heartbeat (one row per cron name) at the end of a run. */
export async function recordCronHealth(
  name: string,
  status: "ok" | "error",
  detail: string
): Promise<void> {
  const db = getServiceClient();
  const row: Record<string, unknown> = { name, last_status: status, detail };
  if (status === "ok") row.last_success_at = new Date().toISOString();
  const { error } = await db.from("cron_health").upsert(row, { onConflict: "name" });
  if (error) console.error("[cron_health] upsert failed:", error);
}

/**
 * Schedule-driven auto-advance: for each real section, compute the quiz it should
 * be on now and move it forward if it is behind. Forward-only (never rewinds).
 * Returns the sections it changed. Used by the cron route. Sections whose track
 * has no schedule rows are safely skipped (never index undefined).
 */
export async function advanceSectionsBySchedule(
  now: Date = new Date()
): Promise<{ section: string; from: number | null; to: number }[]> {
  const realSections = await loadRealSections();
  const sectionRows = await listSections();
  const bySectionId = new Map(sectionRows.map((s) => [s.id, s]));
  const changed: { section: string; from: number | null; to: number }[] = [];

  // Read the DB schedule once (per-section, time-composed; safe-skips empties).
  const schedule = await getScheduleRows(realSections);
  const nowPacific = pacificWallClock(now);
  for (const sec of realSections) {
    const entries = schedule[sec.id];
    if (!entries || entries.length === 0) continue; // no schedule -> skip safely
    const target = resolveActiveQuizFromEntries(entries, nowPacific);
    const current = bySectionId.get(sec.id)?.current_quiz_number ?? null;
    if (current === null || current < target) {
      const r = await setSectionQuiz(sec.id, target, {
        trigger: "cron",
        actor: "advance-sections",
      });
      if (r.ok) {
        console.log(`[advance-sections] ${sec.id}: ${current ?? "—"} -> ${target}`);
        changed.push({ section: sec.id, from: current, to: target });
      }
    }
  }
  if (changed.length > 0) {
    console.log(`[advance-sections] advanced ${changed.length} section(s)`);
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

/** Progress for one quiz (by quiz number), optionally filtered to a section and
 *  always filtered to the caller's scope. */
export async function getQuizProgress(
  quizNumber: number,
  sectionFilter?: string,
  scope: AdminScope = SUPER_ADMIN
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

  // Real students (optionally one section), scoped to the caller.
  let sq = db
    .from("students")
    .select(
      "id, name, email, section_id, sections!inner(is_real, instructor_id), access_codes(code)"
    )
    .eq("sections.is_real", true);
  if (sectionFilter) sq = sq.eq("section_id", sectionFilter);
  const { data: allStudents, error: sErr } = await sq.order("name", { ascending: true });
  if (sErr) throw sErr;
  const students = (allStudents ?? []).filter((s) => {
    const sec = (s as unknown as { sections: { instructor_id: string | null } | null }).sections;
    return isInScope(scope, { instructor_id: sec?.instructor_id ?? null });
  });

  const studentIds = students.map((s) => s.id as string);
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
