import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { generateCodesForModule } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/codes { module, student_ids[] } — admin only.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as
      | { module?: unknown; student_ids?: unknown }
      | null;
    const slug = typeof body?.module === "string" ? body.module.trim() : "";
    const studentIds = Array.isArray(body?.student_ids)
      ? (body!.student_ids as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    if (!slug || studentIds.length === 0) {
      return errorJson("bad_request", 400);
    }

    const codes = await generateCodesForModule(slug, studentIds);
    return json({ ok: true, codes });
  });
}
