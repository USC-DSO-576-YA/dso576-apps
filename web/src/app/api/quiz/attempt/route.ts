import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { loadQuizContext, getAttemptState } from "@/lib/quiz/attempt";
import { healSectionQuiz } from "@/lib/quiz/advance";
import { assertNoNeverClient, assertNoPreCommitLeaks } from "@/lib/quiz/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/quiz/attempt — the student's persisted items (questions + draft
// answers + per-item reveal for committed items) for their CURRENT active quiz.
// Success bodies wear the standard { ok: true, … } envelope (ARCHITECTURE §3).
//
// Before resolving the context, the section LAZILY SELF-HEALS: Hobby cron
// precision is ±59 min, so the class-aligned cron can miss a class start —
// the first student to open the quiz advances a behind-schedule section
// (forward-only, concurrent-safe; the cron stays as backstop).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);

    // Preview identities are pin-driven — never heal from a preview load. A
    // heal failure must never break the quiz load itself (log and continue).
    let active = identity;
    if (!identity.is_preview) {
      const healed = await healSectionQuiz(identity.section_id).catch((e) => {
        console.error("[heal] quiz-load self-heal failed:", e);
        return null;
      });
      // Refresh the already-resolved identity only if it was FOLLOWING the
      // section's (stale) module — a pinned module is left alone.
      if (healed && identity.active_module_id === healed.from_module_id) {
        active = { ...identity, active_module_id: healed.to_module_id };
      }
    }

    const ctx = await loadQuizContext(active);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const state = await getAttemptState(ctx.attempt, ctx.module, active);
    assertNoNeverClient(state); // belt-and-suspenders: rubric never leaks
    assertNoPreCommitLeaks(state.items); // …and no answer_key before commit
    return json({ ok: true, ...state });
  });
}
