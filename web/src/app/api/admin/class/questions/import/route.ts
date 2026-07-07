import { NextRequest } from "next/server";
import { json, errorJson, guard, HttpError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import {
  parseImportPayload,
  importQuestions,
  exportQuestions,
  QuestionValidationError,
} from "@/lib/class/questions";
import seedJson from "@/lib/class/questions.seed.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/class/questions/import — export the current bank as import JSON.
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    const data = await exportQuestions();
    return new Response(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": 'attachment; filename="questions.json"',
      },
    });
  } catch (e) {
    if (e instanceof HttpError) return errorJson(e.code, e.status);
    console.error("[api] export questions error:", e);
    return errorJson("server_error", 500);
  }
}

// POST /api/admin/class/questions/import
//   { questions: [...], replaceAll? }  — upsert on slug; replaceAll archives
//                                        questions absent from the payload
//   { seed: true }                     — import the bundled starter bank
//                                        (lib/class/questions.seed.json)
export async function POST(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return errorJson("bad_request", 400);
    try {
      const payload = body.seed === true ? (seedJson as unknown) : body.questions;
      const items = parseImportPayload(payload);
      const imported = await importQuestions(items, body.replaceAll === true);
      return json({ ok: true, imported, seeded: body.seed === true });
    } catch (e) {
      if (e instanceof QuestionValidationError) return errorJson(e.message, 400);
      throw e;
    }
  });
}
