import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { getHomeworkForStudent } from "@/lib/hw/homework";
import { getLiveSession } from "@/lib/class/sessions";
import { getScheduleRows, type ScheduleBySection } from "@/lib/quiz/schedule-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/hw — the signed-in student's ACTIVE homework week (their section's
// current quiz), personalized with THEIR repo name + GitHub link. hw = null is
// the §5d "No homework posted yet" state (no active module / no week row).
//
// Also carries `live_class: { open }` — the /hw "a live question is open"
// banner flag. This is ROUTE-layer composition (lib/hw must never import
// lib/class — layers.test.ts): the route calls lib/class's getLiveSession for
// the student's section and forwards ONLY the boolean. Nothing about the
// question (title/prompt/fields, let alone correct_choice) may ride along —
// /class is where the question itself is served, stripped.
//
// And `hw_due_before` — the real deadline for the week's work: the moment the
// section's NEXT quiz opens (start of that class), as a Pacific wall-clock
// "YYYY-MM-DDTHH:MM" string from the quiz schedule. ROUTE-layer composition
// again (lib/hw must never import lib/quiz). Best-effort: null when the
// schedule can't resolve it (last week of term, debug section, read failure) —
// the page falls back to static copy.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const [hw, liveSession, schedule] = await Promise.all([
      getHomeworkForStudent(identity),
      identity.section_id ? getLiveSession(Date.now(), identity.section_id) : null,
      identity.section_id
        ? getScheduleRows().catch((): ScheduleBySection => ({})) // best-effort
        : ({} as ScheduleBySection),
    ]);
    const nextQuizAt =
      hw && identity.section_id
        ? (schedule[identity.section_id] ?? []).find(
            (e) => e.quiz_number === hw.quiz_number + 1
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
