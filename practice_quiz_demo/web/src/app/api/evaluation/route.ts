import { NextRequest } from "next/server";
import { after } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import {
  loadSession,
  getItemReveal,
  evaluateItem,
  clearFailedEvaluation,
} from "@/lib/attempt";
import { assertNoNeverClient } from "@/lib/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/evaluation?question_id=…  — poll a short-answer item's reveal/grade.
// If the async grade somehow never ran (cold start lost the after() task), a
// still-pending poll re-kicks it once, so grading is self-healing.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);
    const ctx = await loadSession(session.access_code_id);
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
    }

    const payload = { ok: true, reveal };
    assertNoNeverClient(payload);
    return json(payload);
  });
}

// POST /api/evaluation  { question_id }  — manual re-evaluation (clear a failed
// grade and try again). Used by the "try again" affordance after a failed eval.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);
    const ctx = await loadSession(session.access_code_id);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const body = (await req.json().catch(() => null)) as { question_id?: unknown } | null;
    if (!body || typeof body.question_id !== "string") return errorJson("bad_request", 400);

    // evaluateItem is a no-op once ai_evaluation is set to a real grade, but a
    // failed marker ({error:true}) should be retryable — clear it first.
    await clearFailedEvaluation(ctx.attempt.id, body.question_id);
    await evaluateItem(ctx.attempt.id, body.question_id);

    const reveal = await getItemReveal(ctx.attempt, body.question_id);
    const payload = { ok: true, reveal };
    assertNoNeverClient(payload);
    return json(payload);
  });
}
