import { NextRequest } from "next/server";
import { after } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { loadSession, commitItem, evaluateItem } from "@/lib/attempt";
import { assertNoNeverClient } from "@/lib/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/commit  { question_id }
// Idempotent commit -> reveal. MCQ grades synchronously. Short answer commits
// immediately (reveal carries the model answer + eval_status:"pending") and the
// LLM grade runs AFTER the response is sent; the client polls /api/evaluation.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

    const ctx = await loadSession(session.access_code_id);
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
