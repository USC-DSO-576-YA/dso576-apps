import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { parseImportPayload, importQuestions, exportQuestions, QuestionValidationError } from "@/lib/questions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/questions/import — export the current bank as import JSON.
export async function GET(req: NextRequest) {
  try {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const data = await exportQuestions();
    return new Response(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": 'attachment; filename="questions.json"',
      },
    });
  } catch (e) {
    console.error("[api] export questions error:", e);
    return errorJson("server_error", 500);
  }
}

// POST /api/admin/questions/import { questions: [...], replaceAll? }
//   Upsert on slug; with replaceAll, archive questions absent from the payload.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return errorJson("bad_request", 400);
    const replaceAll = body.replaceAll === true;
    try {
      const items = parseImportPayload(body.questions ?? body);
      const count = await importQuestions(items, replaceAll);
      return json({ ok: true, imported: count });
    } catch (e) {
      if (e instanceof QuestionValidationError) return errorJson(e.message, 400);
      throw e;
    }
  });
}
