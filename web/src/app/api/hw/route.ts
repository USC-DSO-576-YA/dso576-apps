import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { getHomeworkForAccount } from "@/lib/hw/homework";
import { getLiveSession } from "@/lib/class/sessions";
import { healSectionQuiz } from "@/lib/quiz/advance";
import { getScheduleRows, type ScheduleBySection } from "@/lib/quiz/schedule-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/hw — the signed-in student's ACTIVE homework week (their section's
// current quiz), with its shared repo, instructions, dues, and optional
// student-safe Gradescope assignment link. hw = null is
// the §5d "No homework posted yet" state (no active module / no week row).
//
// Also carries `live_class: { open }` — the /hw "a live question is open"
// banner flag. This is ROUTE-layer composition (lib/hw must never import
// lib/class — layers.test.ts): the route calls lib/class's getLiveSession for
// the student's section and forwards ONLY the boolean. Nothing about the
// question (title/prompt/fields, let alone correct_choice) may ride along —
// /class is where the question itself is served, stripped.
//
// And `hw_due_before` — the real deadline for the week's work: the moment
// THIS week's quiz starts, as a Pacific wall-clock "YYYY-MM-DDTHH:MM" string
// from the quiz schedule. Quiz N closes module N (syllabus: the artifact is
// "due before the quiz that closes the module", and the practice quiz is due
// "before each quiz"), so week N's deadline is quiz N's meeting — NOT quiz
// N+1's, which is what this computed until 2026-08-17. ROUTE-layer composition
// again (lib/hw must never import lib/quiz). Best-effort: null when the
// schedule can't resolve it (last week of term, debug section, read failure) —
// the page falls back to static copy.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);

    // Same lazy self-heal as /api/quiz/attempt: the ACTIVE homework week IS
    // the section's current quiz, so a student who goes straight to /hw on
    // quiz day must not read a stale pointer just because the imprecise
    // Hobby cron hasn't fired yet. Forward-only; failure never breaks /hw.
    let active = identity;
    if (!identity.is_preview) {
      const healed = await healSectionQuiz(identity.section_id).catch((e) => {
        console.error("[heal] hw-load self-heal failed:", e);
        return null;
      });
      // Refresh the resolved identity only if it was FOLLOWING the section's
      // (stale) module — a pinned module is left alone.
      if (healed && identity.active_module_id === healed.from_module_id) {
        active = { ...identity, active_module_id: healed.to_module_id };
      }
    }

    const [hw, liveSession, schedule] = await Promise.all([
      getHomeworkForAccount(active),
      identity.section_id ? getLiveSession(Date.now(), identity.section_id) : null,
      identity.section_id
        ? getScheduleRows().catch((): ScheduleBySection => ({})) // best-effort
        : ({} as ScheduleBySection),
    ]);
    const nextQuizAt =
      hw && identity.section_id
        ? (schedule[identity.section_id] ?? []).find(
            (e) => e.quiz_number === hw.quiz_number
          )?.advance_at ?? null
        : null;
    return json({
      ok: true,
      hw,
      hw_due_before: nextQuizAt,
      live_class: { open: liveSession !== null },
    });
  });
}
