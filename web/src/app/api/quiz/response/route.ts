import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { loadQuizContext, saveDraft } from "@/lib/quiz/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/quiz/response  { question_id, answer_text?, selected_choice? }
// Draft autosave. Committed items are final, so saveDraft returns "locked".
export async function POST(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);

    const ctx = await loadQuizContext(identity);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const body = (await req.json().catch(() => null)) as
      | { question_id?: unknown; answer_text?: unknown; selected_choice?: unknown }
      | null;
    if (!body || typeof body.question_id !== "string") {
      return errorJson("bad_request", 400);
    }

    const result = await saveDraft(ctx.attempt, body.question_id, {
      answer_text: typeof body.answer_text === "string" ? body.answer_text : null,
      selected_choice:
        typeof body.selected_choice === "string" ? body.selected_choice : null,
    });
    if (!result.ok) {
      const status = result.error === "locked" ? 403 : 400;
      return errorJson(result.error ?? "bad_request", status);
    }
    return json({ ok: true, saved_at: new Date().toISOString() });
  });
}
