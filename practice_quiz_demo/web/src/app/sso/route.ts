import { NextRequest, NextResponse } from "next/server";
import { verifyHandoff } from "@/lib/cookies";
import { setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /sso?sso=<token> — cross-app SSO landing (plan §3.4). Verifies the
// short-lived hand-off token minted by the other app's CourseNav, sets THIS app's
// pq_session cookie, then 302-redirects to the app home with `sso` stripped
// (mitigates referrer/log leakage; pairs with the ≤60s token expiry). On an
// invalid/expired token it just redirects home (the student re-enters their code).
//
// Uses the nodejs runtime because token verification needs node:crypto HMAC. The
// pair app links here as `<app>/sso?sso=<token>` (see CourseNav).
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("sso");
  const home = new URL("/", req.url);
  const res = NextResponse.redirect(home, 302);

  if (token) {
    const payload = verifyHandoff(token);
    if (payload) {
      const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 120); // ~a semester
      setSessionCookie(res, { access_code_id: payload.access_code_id }, expires);
    }
  }
  return res;
}
