import { NextRequest } from "next/server";
import { after } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import {
  loadQuizContext,
  getItemReveal,
  evaluateItem,
  clearFailedEvaluation,
  retryFailedEvaluation,
} from "@/lib/quiz/attempt";
import { assertNoNeverClient } from "@/lib/quiz/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Re-kicked grades run in after() with a 30s upstream timeout (llm-config.ts);
// give the function headroom so the platform default can't kill them mid-grade.
export const maxDuration = 60;

// GET /api/quiz/evaluation?question_id=…  — poll a short-answer item's
// reveal/grade. Self-healing: if the async grade somehow never ran (cold start
// lost the after() task), a still-pending poll re-kicks it; a FAILED grade is
// auto-retried the same way (retryFailedEvaluation enforces the attempts<3 +
// min-age policy and a guarded clear so concurrent polls don't stampede).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const ctx = await loadQuizContext(identity);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const questionId = req.nextUrl.searchParams.get("question_id");
    if (!questionId) return errorJson("bad_request", 400);

    const reveal = await getItemReveal(ctx.attempt, questionId);
    if (!reveal) return errorJson("not_found", 404);

    if (reveal.eval_status === "pending") {
      const attemptId = ctx.attempt.id;
      after(async () => {
        try {
          await evaluateItem(attemptId, questionId);
        } catch (e) {
          console.error("[evaluation] re-eval error:", e);
        }
      });
    } else if (reveal.eval_status === "failed") {
      const attemptId = ctx.attempt.id;
      after(async () => {
        try {
          await retryFailedEvaluation(attemptId, questionId);
        } catch (e) {
          console.error("[evaluation] auto-retry error:", e);
        }
      });
    }

    const payload = { ok: true, reveal };
    assertNoNeverClient(payload);
    return json(payload);
  });
}

// POST /api/quiz/evaluation  { question_id }  — manual re-evaluation (clear a
// failed grade and try again). Used by the "try again" affordance.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const ctx = await loadQuizContext(identity);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const body = (await req.json().catch(() => null)) as { question_id?: unknown } | null;
    if (!body || typeof body.question_id !== "string") return errorJson("bad_request", 400);

    // evaluateItem is a no-op once ai_evaluation is set to a real grade, but a
    // failed marker should be retryable — clear it first (guarded, so a racing
    // poll can't double-grade) and carry the attempts count forward.
    const { priorAttempts } = await clearFailedEvaluation(ctx.attempt.id, body.question_id);
    await evaluateItem(ctx.attempt.id, body.question_id, { priorAttempts });

    const reveal = await getItemReveal(ctx.attempt, body.question_id);
    const payload = { ok: true, reveal };
    assertNoNeverClient(payload);
    return json(payload);
  });
}
