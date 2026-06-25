import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { addStudent, listStudents } from "@/lib/admin";
import { ensurePersonalCode } from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_SECTIONS = new Set(["mon_wed", "tue_thu"]);

// GET /api/admin/students — admin only. Full real roster (with each code).
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const students = await listStudents();
    return json({ ok: true, students });
  });
}

// POST /api/admin/students { name, email?, section } — admin only. Adds the
// student and mints their one personal code.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as
      | { name?: unknown; email?: unknown; section?: unknown }
      | null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    const section = typeof body?.section === "string" ? body.section.trim() : "";
    if (!name || !VALID_SECTIONS.has(section)) return errorJson("bad_request", 400);

    const student = await addStudent(name, email || null, section);
    const code = await ensurePersonalCode(student.id);
    return json({
      ok: true,
      student: { id: student.id, name, email: email || null, section, code },
    });
  });
}
