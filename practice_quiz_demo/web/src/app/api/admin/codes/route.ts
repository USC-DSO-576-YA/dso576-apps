import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { generateCodes } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/codes { student_ids[] } — admin only. v2: one personal code
// per student (module-independent).
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as { student_ids?: unknown } | null;
    const studentIds = Array.isArray(body?.student_ids)
      ? (body!.student_ids as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    if (studentIds.length === 0) return errorJson("bad_request", 400);

    const codes = await generateCodes(studentIds, admin.scope);
    return json({ ok: true, codes });
  });
}
