import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { updateStudent, type StudentEdit } from "@/lib/adminRoster";
import { GithubTakenError } from "@/lib/students";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/admin/student { id, name?, email?, github_username? }
// Correct a student's name / email / GitHub username. Scope-guarded.
export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as
      | ({ id?: unknown } & StudentEdit)
      | null;
    if (!body || typeof body.id !== "string") return errorJson("bad_request", 400);

    const edit: StudentEdit = {};
    if (typeof body.name === "string") edit.name = body.name;
    if ("email" in body) edit.email = (body.email as string | null) ?? null;
    if ("github_username" in body)
      edit.github_username = (body.github_username as string | null) ?? null;

    try {
      const row = await updateStudent(admin.scope, body.id, edit);
      if (!row) return errorJson("not_found_or_out_of_scope", 404);
      return json({ ok: true, row });
    } catch (e) {
      if (e instanceof GithubTakenError) return errorJson("github_taken", 400);
      throw e;
    }
  });
}
