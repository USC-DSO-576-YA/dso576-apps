import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { loadQuizContext, getAttemptState } from "@/lib/quiz/attempt";
import { assertNoNeverClient } from "@/lib/quiz/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/quiz/attempt — the student's persisted items (questions + draft
// answers + per-item reveal for committed items) for their CURRENT active quiz.
// Success bodies wear the standard { ok: true, … } envelope (ARCHITECTURE §3).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);

    const ctx = await loadQuizContext(identity);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const state = await getAttemptState(ctx.attempt, ctx.module, identity);
    assertNoNeverClient(state); // belt-and-suspenders: rubric never leaks
    return json({ ok: true, ...state });
  });
}
