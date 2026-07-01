import { NextRequest, NextResponse } from "next/server";
import { verifyHandoff } from "@/lib/cookies";
import { setSessionCookie } from "@/lib/auth";
import { resolveCode } from "@/lib/quizClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /sso?sso=<token> — cross-app single sign-on receiver (§3.4). Verifies the
// hand-off token (shared SESSION_SECRET, kind==="handoff"), resolves the
// student's section from the access_code_id via the quiz app, sets icw_session,
// then 302-redirects to "/" with the token stripped (referrer/log hygiene;
// pairs with the ≤60s token expiry). An invalid/expired token just lands the
// student on "/" with no cookie (they can enter their code).
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get("sso");
  const clean = new URL("/", url.origin);
  const res = NextResponse.redirect(clean, 302);

  const payload = verifyHandoff(token);
  if (!payload) return res;

  // Resolve the section for this access code (the token carries no section_id).
  const resolved = await resolveCode({ access_code_id: payload.access_code_id }).catch(() => null);
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 120); // ~ a semester
  setSessionCookie(
    res,
    { access_code_id: payload.access_code_id, section_id: resolved?.section_id, student_id: resolved?.student_id || undefined },
    expires
  );
  return res;
}
