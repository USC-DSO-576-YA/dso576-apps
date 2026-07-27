import { getServiceClient } from "../db";
import { loadRealSections } from "../core/sections";
import { pacificWallClock } from "./schedule";
import { getScheduleRows, resolveActiveQuizFromEntries } from "./schedule-db";

// Quiz transitions + cron observability (ported from practice_quiz_demo
// admin.ts — the cron/advance half only). Every advance (cron or a future
// manual "set quiz" in the admin console) flows through setSectionQuiz and
// writes a quiz_change_log row; the cron records health in cron_health.
// (The rest of the old admin.ts — roster, code minting, per-quiz progress —
// lives in core/accounts and the admin routes.)

export type QuizChangeTrigger = "cron" | "manual" | "sync" | "heal";

/**
 * Set a section's current quiz by quiz number. THE single choke point for a
 * quiz change (manual admin + cron + lazy heal). Records a `quiz_change_log`
 * row on a real change (from !== to), threading the trigger + actor for the
 * paper trail. Concurrent-safe: the UPDATE is conditional on the module
 * actually changing, so two racing callers (e.g. two students opening the quiz
 * at class start) produce ONE update and ONE log row — the loser's UPDATE
 * matches zero rows and skips the log.
 */
export async function setSectionQuiz(
  sectionId: string,
  quizNumber: number,
  audit: { trigger: QuizChangeTrigger; actor: string | null }
): Promise<{
  ok: boolean;
  error?: string;
  from?: number | null;
  to?: number;
  /** The modules.id now current (set on ok — callers refreshing an identity). */
  module_id?: string;
}> {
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

  // Conditional write: only flip a row whose current_module_id differs (the
  // is.null arm covers a never-set section — NULL never matches neq). The
  // returned rows tell us whether THIS call did the flip.
  const { data: updated, error } = await db
    .from("sections")
    .update({ current_module_id: mod.id, updated_at: new Date().toISOString() })
    .eq("id", sectionId)
    .or(`current_module_id.is.null,current_module_id.neq.${mod.id}`)
    .select("id");
  if (error) throw error;
  const didUpdate = (updated ?? []).length > 0;

  // Paper trail: log only a real change made by THIS call. `trigger` is a
  // reserved word — the column is quoted in the schema; supabase-js sends the
  // key verbatim. A racer that lost the conditional UPDATE logs nothing.
  if (didUpdate && fromQuiz !== toQuiz) {
    const { error: logErr } = await db.from("quiz_change_log").insert({
      section_id: sectionId,
      from_quiz: fromQuiz,
      to_quiz: toQuiz,
      trigger: audit.trigger,
      actor: audit.actor,
    });
    if (logErr) console.error("[quiz_change_log] insert failed:", logErr);
  }
  return { ok: true, from: fromQuiz, to: toQuiz, module_id: mod.id as string };
}

/**
 * Lazy self-heal for ONE section (called from the quiz-load route). Vercel
 * Hobby cron precision is ±59 minutes, so a class-aligned cron fire can land
 * BEFORE class start (no-op) and not again until after class ends — leaving a
 * section on last week's quiz for a whole period. This closes that gap: when a
 * student opens the quiz and the schedule says their section is behind,
 * advance it right there. Forward-only, idempotent, concurrent-safe (rides
 * setSectionQuiz's conditional UPDATE). The cron stays as the backstop for
 * sections nobody opens.
 *
 * Cost when in sync (the common case): two indexed reads (section row +
 * quiz_schedule). Returns the module flip when it advanced, else null (in
 * sync / ahead / non-real section / no resolvable schedule).
 */
export async function healSectionQuiz(
  sectionId: string | null,
  now: Date = new Date()
): Promise<{ from_module_id: string | null; to_module_id: string } | null> {
  if (!sectionId) return null;
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select(
      "id, is_real, instructor_id, meeting_days, meeting_time, current_module_id, modules(quiz_number)"
    )
    .eq("id", sectionId)
    .maybeSingle();
  if (error) throw error;
  const sec = data as unknown as {
    id: string;
    is_real: boolean | null;
    instructor_id: string | null;
    meeting_days: string | null;
    meeting_time: string | null;
    current_module_id: string | null;
    modules: { quiz_number: number } | null;
  } | null;
  if (!sec) return null;
  // Same gates as the cron loop: only REAL, schedulable sections auto-advance
  // (the shared debug bucket and a section without a track are never touched).
  if (sec.is_real !== true) return null;
  if (!sec.instructor_id || !sec.meeting_days || !sec.meeting_time) return null;

  const schedule = await getScheduleRows([sec]);
  const entries = schedule[sec.id];
  if (!entries || entries.length === 0) return null; // no schedule -> no-op

  const target = resolveActiveQuizFromEntries(entries, pacificWallClock(now));
  const current = sec.modules?.quiz_number ?? null;
  if (current !== null && current >= target) return null; // in sync or ahead

  const fromModuleId = sec.current_module_id ?? null; // capture BEFORE the write
  const r = await setSectionQuiz(sec.id, target, { trigger: "heal", actor: "quiz-load" });
  if (!r.ok || !r.module_id) return null;
  console.log(`[heal] ${sec.id}: ${current ?? "—"} -> ${target} (lazy advance on quiz load)`);
  return { from_module_id: fromModuleId, to_module_id: r.module_id };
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

/** One cron's heartbeat row (admin Overview ops-health card), or null if the
 *  cron has never reported. */
export interface CronHealthRow {
  name: string;
  last_success_at: string | null;
  last_status: string | null;
  detail: string | null;
}

export async function getCronHealth(name: string): Promise<CronHealthRow | null> {
  const db = getServiceClient();
  const { data, error } = await db.from("cron_health").select("*").eq("name", name).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = data as Record<string, unknown>;
  return {
    name: String(r.name),
    last_success_at: r.last_success_at ? String(r.last_success_at) : null,
    last_status: r.last_status ? String(r.last_status) : null,
    detail: r.detail ? String(r.detail) : null,
  };
}

/** One quiz_change_log row (the paper trail every setSectionQuiz writes). */
export interface QuizChangeRow {
  section_id: string | null;
  from_quiz: number | null;
  to_quiz: number | null;
  trigger: string | null;
  actor: string | null;
  created_at: string;
}

/**
 * Newest quiz_change_log rows for the ops-health card, scope-filtered by
 * section ids (null = super-admin / all sections; empty array = nothing —
 * same convention as listSessions).
 */
export async function listQuizChanges(
  sectionIds: string[] | null,
  limit = 5
): Promise<QuizChangeRow[]> {
  const db = getServiceClient();
  if (sectionIds !== null && sectionIds.length === 0) return [];
  let q = db
    .from("quiz_change_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (sectionIds !== null) q = q.in("section_id", sectionIds);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    return {
      section_id: r.section_id ? String(r.section_id) : null,
      from_quiz: typeof r.from_quiz === "number" ? r.from_quiz : null,
      to_quiz: typeof r.to_quiz === "number" ? r.to_quiz : null,
      trigger: r.trigger ? String(r.trigger) : null,
      actor: r.actor ? String(r.actor) : null,
      created_at: String(r.created_at),
    };
  });
}

/** Each section's current quiz number (via its current_module_id join).
 *  Exported for the admin Quizzes tab (Current vs Schedule-says). */
export async function currentQuizBySection(): Promise<Map<string, number | null>> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("id, modules(quiz_number)")
    .order("id", { ascending: true });
  if (error) throw error;
  const out = new Map<string, number | null>();
  for (const s of data ?? []) {
    const m = (s as unknown as { modules: { quiz_number: number } | null }).modules;
    out.set(s.id as string, m?.quiz_number ?? null);
  }
  return out;
}

/**
 * Schedule-driven auto-advance: for each real section, compute the quiz it
 * should be on now and move it forward if it is behind. Forward-only (never
 * rewinds). Returns the sections it changed. Used by the cron route. Sections
 * whose track has no schedule rows are safely skipped (never index undefined).
 */
export async function advanceSectionsBySchedule(
  now: Date = new Date()
): Promise<{ section: string; from: number | null; to: number }[]> {
  const realSections = await loadRealSections();
  const currentBySection = await currentQuizBySection();
  const changed: { section: string; from: number | null; to: number }[] = [];

  // Read the DB schedule once (per-section, time-composed; safe-skips empties).
  const schedule = await getScheduleRows(realSections);
  const nowPacific = pacificWallClock(now);
  for (const sec of realSections) {
    const entries = schedule[sec.id];
    if (!entries || entries.length === 0) continue; // no schedule -> skip safely
    const target = resolveActiveQuizFromEntries(entries, nowPacific);
    const current = currentBySection.get(sec.id) ?? null;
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
