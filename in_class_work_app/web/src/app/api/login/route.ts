import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { setSessionCookie, clearSessionCookie } from "@/lib/auth";
import { resolveCode } from "@/lib/quizClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/login { code } — direct code entry (§3.3 path b). Resolves the code
// against the quiz app (the authoritative resolver), then mints the icw_session
// cookie carrying { access_code_id, section_id }. The client caches the raw code
// in localStorage (icw_code) so a returning student is auto-logged-in.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
    const code = body && typeof body.code === "string" ? body.code.trim() : "";
    if (!code) return errorJson("invalid_code", 400);

    const resolved = await resolveCode({ code });
    if (!resolved) return errorJson("invalid_code", 401);

    const res = json({ ok: true, section_id: resolved.section_id });
    const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 120); // ~ a semester
    setSessionCookie(
      res,
      { access_code_id: resolved.access_code_id, section_id: resolved.section_id, student_id: resolved.student_id || undefined },
      expires
    );
    return res;
  });
}

// DELETE /api/login — sign out (clear icw_session). localStorage cleared client-side.
export async function DELETE() {
  const res = json({ ok: true });
  clearSessionCookie(res);
  return res;
}
