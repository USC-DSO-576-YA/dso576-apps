import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { addStudent, listStudents } from "@/lib/admin";
import { ensurePersonalCode } from "@/lib/attempt";
import { loadRealSections, isInScope } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/students — admin only. In-scope real roster (with each code).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const students = await listStudents(admin.scope);
    return json({ ok: true, students });
  });
}

// POST /api/admin/students { name, email?, section } — admin only. Validates the
// section against the caller's in-scope real sections, then adds the student and
// mints their one personal code.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as
      | { name?: unknown; email?: unknown; section?: unknown }
      | null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    // R3: normalize to match the onConflict:"email" key (prevents duplicate rows).
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const section = typeof body?.section === "string" ? body.section.trim() : "";
    if (!name || !section) return errorJson("bad_request", 400);

    const target = (await loadRealSections()).find((s) => s.id === section);
    if (!target) return errorJson("bad_section", 400);
    if (!isInScope(admin.scope, target)) return errorJson("forbidden", 403);

    const student = await addStudent(name, email || null, section);
    const code = await ensurePersonalCode(student.id);
    return json({
      ok: true,
      student: { id: student.id, name, email: email || null, section, code },
    });
  });
}
