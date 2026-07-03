import { NextRequest, NextResponse } from "next/server";
import { verifyAdminHandoff } from "@/lib/cookies";
import { setAdminCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /admin/sso?sso=<token> — cross-app ADMIN SSO landing. Verifies the ~60s
// hand-off token minted by another app's admin nav, sets THIS app's cw_admin
// cookie with the carried scope, then 302-redirects to /admin (token stripped).
// On an invalid/expired token it redirects to /admin, where the sign-in form shows.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("sso");
  const dest = new URL("/admin", req.url);
  const res = NextResponse.redirect(dest, 302);
  if (token) {
    const payload = verifyAdminHandoff(token);
    if (payload) setAdminCookie(res, payload.scope);
  }
  return res;
}
