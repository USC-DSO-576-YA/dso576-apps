import { getServiceClient } from "../db";
import { loadRealSections } from "../core/sections";
import { pacificWallClock } from "./schedule";
import { getScheduleRows, resolveActiveQuizFromEntries } from "./schedule-db";

// Quiz transitions + cron observability (ported from practice_quiz_demo
// admin.ts — the cron/advance half only). Every advance (cron or a future
// manual "set quiz" in the admin console) flows through setSectionQuiz and
// writes a quiz_change_log row; the cron records health in cron_health.
//
// TODO(phase 7): the rest of the old admin.ts (roster, code minting, per-quiz
// progress) is ported with the admin console, not here.

export type QuizChangeTrigger = "cron" | "manual" | "sync";

/**
 * Set a section's current quiz by quiz number. THE single choke point for a
 * quiz change (manual admin + cron). Records a `quiz_change_log` row on a real
 * change (from !== to), threading the trigger + actor for the paper trail.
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
