import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { resolveStudentByCode, resolveStudentById } from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/resolve-code { code } | { access_code_id } — the shared identity read
// (plan §3.4). Wraps the quiz app's single resolver so the in-class app never
// copies it and never touches the quiz app's tables.
//
// Two keys, one shape out:
//   * { code }           — direct code entry (the in-class code gate).
//   * { access_code_id } — the SSO hand-off path, whose token carries only the
//     access_code_id, never the raw code (see in-class /sso + quizClient.ts).
// `code` wins if both are present.
//
// Response: { access_code_id, student_id, section_id }  (404 on unknown code/id)
export async function POST(req: NextRequest) {
  return guard(async () => {
    const body = (await req.json().catch(() => null)) as
      | { code?: unknown; access_code_id?: unknown }
      | null;
    const code = body && typeof body.code === "string" ? body.code.trim() : "";
    const accessCodeId =
      body && typeof body.access_code_id === "string" ? body.access_code_id.trim() : "";

    if (!code && !accessCodeId) return errorJson("invalid_code", 400);

    const login = code
      ? await resolveStudentByCode(code)
      : await resolveStudentById(accessCodeId);
    if (!login) return errorJson("invalid_code", 404);

    return json({
      access_code_id: login.access_code_id,
      student_id: login.student_id,
      section_id: login.section_id,
    });
  });
}
