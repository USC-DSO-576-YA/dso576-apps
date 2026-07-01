import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { resolveStudentByCode } from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/resolve-code { code } — the shared identity read (plan §3.4). Wraps
// resolveStudentByCode (the single owner) so the in-class app never copies it and
// never touches the quiz app's tables.
//
// Response: { access_code_id, student_id, section_id }  (404 on unknown code)
export async function POST(req: NextRequest) {
  return guard(async () => {
    const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
    const code = body && typeof body.code === "string" ? body.code : "";
    if (!code.trim()) return errorJson("invalid_code", 400);

    const login = await resolveStudentByCode(code);
    if (!login) return errorJson("invalid_code", 404);

    return json({
      access_code_id: login.access_code_id,
      student_id: login.student_id,
      section_id: login.section_id,
    });
  });
}
