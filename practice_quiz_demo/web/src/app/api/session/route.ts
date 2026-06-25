import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { setSessionCookie, SESSION_COOKIE } from "@/lib/auth";
import { resolveStudentByCode, getModuleById, ensureAttempt } from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/session  { code }
// Module-less in v2: the code resolves the student, their section, and the active
// quiz (debug pin wins). Creates/resumes the attempt and sets the signed cookie.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
    const code = body && typeof body.code === "string" ? body.code : "";
    if (!code.trim()) return errorJson("invalid_code", 400);

    const login = await resolveStudentByCode(code);
    if (!login) return errorJson("invalid_code", 401);
    if (!login.active_module_id) return errorJson("no_active_quiz", 409);

    const mod = await getModuleById(login.active_module_id);
    if (!mod) return errorJson("no_active_quiz", 409);

    await ensureAttempt(login.student_id, mod);

    const res = json({ ok: true, quiz_number: mod.quiz_number });
    const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 120); // ~ a semester
    setSessionCookie(res, { access_code_id: login.access_code_id }, expires);
    return res;
  });
}

// DELETE /api/session — sign out (clear the cookie). localStorage is cleared client-side.
export async function DELETE() {
  const res = json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
