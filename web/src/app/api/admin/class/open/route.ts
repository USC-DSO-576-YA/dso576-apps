import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { getQuestion } from "@/lib/class/questions";
import { openSession } from "@/lib/class/sessions";
import type { QuestionRow } from "@/lib/class/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MINUTES_MIN = 1;
const MINUTES_MAX = 180;
const MAX_LABEL = 120;
const MAX_TITLE = 120;
const DEFAULT_BLANK_TITLE = "In-class response";

// A synthetic, un-stored question for a "blank" ad-hoc box: the instructor
// poses the question aloud and students answer in a single open text box.
function blankQuestion(title: string): QuestionRow {
  return {
    id: "", // no source row; stored as a null question_id on the session
    slug: "blank",
    title: title.trim() || DEFAULT_BLANK_TITLE,
    prompt: "",
    inputs: null,
    fields: [{ id: "response", type: "text", label: "Your response", required: true }],
    default_minutes: 5,
    sort_order: 0,
    archived: false,
  };
}

// POST /api/admin/class/open { section_id, question_id?, blank?, minutes, label?, title? }
// Open a question (or a blank box) FOR A SECTION for `minutes`. Closes only
// that section's open session and snapshots the question. requireAdmin first;
// section_id is required and must be in the caller's scope.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      question_id?: unknown;
      blank?: unknown;
      minutes?: unknown;
      label?: unknown;
      title?: unknown;
      warmup?: unknown;
    } | null;
    const isWarmup = body?.warmup === true;

    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    if (!sectionId) return errorJson("section_required", 400);
    if (!(await canActOnSection(admin.scope, sectionId))) return errorJson("forbidden", 403);

    const minutes = Number(body?.minutes);
    if (!Number.isFinite(minutes) || minutes < MINUTES_MIN || minutes > MINUTES_MAX) {
      return errorJson("bad_minutes", 400);
    }
    const label = typeof body?.label === "string" ? body.label.trim().slice(0, MAX_LABEL) : "";

    let question: QuestionRow | null;
    if (body?.blank === true) {
      const title = typeof body?.title === "string" ? body.title.slice(0, MAX_TITLE) : "";
      question = blankQuestion(title);
    } else {
      const questionId = typeof body?.question_id === "string" ? body.question_id : "";
      if (!questionId) return errorJson("bad_request", 400);
      question = await getQuestion(questionId);
      if (!question || question.archived) return errorJson("invalid_question", 404);
    }

    try {
      const session = await openSession(
        question,
        Math.round(minutes),
        Date.now(),
        sectionId,
        label || null,
        isWarmup
      );
      return json({
        ok: true,
        session: {
          session_id: session.id,
          section_id: session.section_id,
          title: session.question_title,
          label: session.label,
          is_warmup: session.is_warmup,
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
