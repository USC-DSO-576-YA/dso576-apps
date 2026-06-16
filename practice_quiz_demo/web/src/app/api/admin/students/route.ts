import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { addStudent, listStudents } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/students — admin only. Returns the full roster so the admin
// page can offer existing students (not just ones added this session) for codes.
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const students = await listStudents();
    return json({ ok: true, students });
  });
}

// POST /api/admin/students { name, email } — admin only.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as
      | { name?: unknown; email?: unknown }
      | null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    if (!name || !email) return errorJson("bad_request", 400);

    const student = await addStudent(name, email);
    return json({ ok: true, student });
  });
}
