import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import {
  resolveSession,
  upsertResponse,
  isGradedQuestion,
  isAfterDue,
  isBeforeOpen,
} from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/response  { question_id, answer_text?, selected_choice? }  (autosave)
export async function POST(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

    const ctx = await resolveSession(session);
    if (!ctx) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as
      | { question_id?: unknown; answer_text?: unknown; selected_choice?: unknown }
      | null;
    if (!body || typeof body.question_id !== "string") {
      return errorJson("bad_request", 400);
    }

    // Timing guards: not open yet, or read-only after the due date.
    if (isBeforeOpen(ctx.module)) return errorJson("not_open", 403);
    if (isAfterDue(ctx.module)) return errorJson("read_only", 403);

    // After submit, graded answers are locked; practice rows stay editable.
    if (ctx.attempt.is_submitted) {
      const graded = await isGradedQuestion(ctx.attempt, body.question_id);
      if (graded) return errorJson("locked", 403);
    }

    const result = await upsertResponse(ctx.attempt, body.question_id, {
      answer_text: typeof body.answer_text === "string" ? body.answer_text : null,
      selected_choice:
        typeof body.selected_choice === "string" ? body.selected_choice : null,
    });
    if (!result.ok) return errorJson(result.error ?? "bad_request", 400);

    return json({ ok: true, saved_at: new Date().toISOString() });
  });
}
