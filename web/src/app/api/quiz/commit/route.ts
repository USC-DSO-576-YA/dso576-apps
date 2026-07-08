import { NextRequest } from "next/server";
import { after } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { loadQuizContext, commitItem, evaluateItem } from "@/lib/quiz/attempt";
import { assertNoNeverClient } from "@/lib/quiz/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The LLM grade runs in after() with a 30s upstream timeout (llm-config.ts);
// give the function headroom so the platform default can't kill it mid-grade.
export const maxDuration = 60;

// POST /api/quiz/commit  { question_id }
// Idempotent commit -> reveal. MCQ grades synchronously. Short answer commits
// immediately (reveal carries the model answer + eval_status:"pending") and the
// LLM grade runs AFTER the response is sent; the client polls /api/quiz/evaluation.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);

    const ctx = await loadQuizContext(identity);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const body = (await req.json().catch(() => null)) as { question_id?: unknown } | null;
    if (!body || typeof body.question_id !== "string") {
      return errorJson("bad_request", 400);
    }
    const questionId = body.question_id;

    const result = await commitItem(ctx.attempt, questionId);
    if (!result.ok || !result.reveal) {
      const status = result.error === "no_answer" ? 400 : 404;
      return errorJson(result.error ?? "bad_request", status);
    }

    if (result.needs_eval) {
      const attemptId = ctx.attempt.id;
      after(async () => {
        try {
          await evaluateItem(attemptId, questionId);
        } catch (e) {
          console.error("[commit] async eval error:", e);
        }
      });
    }

    const payload = { ok: true, reveal: result.reveal };
    assertNoNeverClient(payload);
    return json(payload);
  });
}
