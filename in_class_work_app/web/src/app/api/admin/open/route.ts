import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { getQuestion } from "@/lib/questions";
import { openSession } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MINUTES_MIN = 1;
const MINUTES_MAX = 180;

// POST /api/admin/open { question_id, minutes } — open a question for `minutes`.
// Closes any currently-open session and snapshots the question.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const body = (await req.json().catch(() => null)) as
      | { question_id?: unknown; minutes?: unknown }
      | null;
    const questionId = typeof body?.question_id === "string" ? body.question_id : "";
    const minutes = Number(body?.minutes);
    if (!questionId) return errorJson("bad_request", 400);
    if (!Number.isFinite(minutes) || minutes < MINUTES_MIN || minutes > MINUTES_MAX) {
      return errorJson("bad_minutes", 400);
    }

    const question = await getQuestion(questionId);
    if (!question || question.archived) return errorJson("invalid_question", 404);

    try {
      const session = await openSession(question, Math.round(minutes), Date.now());
      return json({
        ok: true,
        session: {
          session_id: session.id,
          title: session.question_title,
          opened_at: session.opened_at,
          closes_at: session.closes_at,
        },
      });
    } catch (e) {
      if (e instanceof Error && e.message === "already_open") return errorJson("already_open", 409);
      throw e;
    }
  });
}
