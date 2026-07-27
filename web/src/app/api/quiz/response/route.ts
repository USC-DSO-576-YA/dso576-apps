import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { loadQuizContext, saveDraft } from "@/lib/quiz/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/quiz/response  { question_id, answers: {partId: value | null} }
// Draft autosave — PARTIAL-MAP protocol (plan §5): only the parts present in
// the body are touched; they are merged per-part server-side (two tabs no
// longer clobber whole-item state). Committed items are final, so saveDraft
// returns "locked". Per-part validation/size caps live in the parts registry;
// this route adds the TOTAL body cap (unbounded jsonb answers = DoS +
// LLM-cost amplification).

// Route-level total body cap (~100KB → 400 oversize). Not exported — Next's
// route-module type check forbids extra exports; tests pin the behavior.
const BODY_MAX_CHARS = 100_000;

export async function POST(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);

    // Cheap DoS defense before any JSON parse or DB read.
    const raw = await req.text().catch(() => null);
    if (raw === null) return errorJson("bad_request", 400);
    if (raw.length > BODY_MAX_CHARS) return errorJson("oversize", 400);

    let body: { question_id?: unknown; answers?: unknown } | null = null;
    try {
      body = JSON.parse(raw) as { question_id?: unknown; answers?: unknown };
    } catch {
      body = null;
    }
    if (
      !body ||
      typeof body.question_id !== "string" ||
      body.answers === null ||
      typeof body.answers !== "object" ||
      Array.isArray(body.answers)
    ) {
      return errorJson("bad_request", 400);
    }

    const ctx = await loadQuizContext(identity);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const result = await saveDraft(ctx.attempt, body.question_id, {
      answers: body.answers,
    });
    if (!result.ok) {
      const status = result.error === "locked" ? 403 : result.error === "not_found" ? 404 : 400;
      return errorJson(result.error ?? "bad_request", status);
    }
    return json({ ok: true, saved_at: new Date().toISOString() });
  });
}
