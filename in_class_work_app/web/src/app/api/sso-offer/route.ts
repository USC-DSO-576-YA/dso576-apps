import { NextRequest, NextResponse } from "next/server";
import { errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { signHandoff } from "@/lib/cookies";
import { validReturnOrigin } from "@/lib/sso";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/sso-offer?return=<url> — silent unified sign-in offer (§A / §3.4).
// The OTHER app redirects an unauthenticated student here to check whether THIS
// app already has a session:
//   * `return` MUST be one of the known SSO-capable course-app origins (quiz or
//     in-class); anything else is rejected 400 to prevent an open redirect.
//   * If THIS app has a logged-in student (icw_session): mint a ~60s hand-off
//     token and 302 to <return>/sso?sso=<token> (the other app's /sso sets its
//     session).
//   * If not: 302 to <return>/?sso=none so the student lands back and — guarded by
//     the caller's `dso_sso_tried` flag — sees code entry with no second bounce.
// nodejs runtime: hand-off minting needs node:crypto HMAC.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const origin = validReturnOrigin(req.nextUrl.searchParams.get("return"));
    if (!origin) return errorJson("bad_return", 400);

    const session = readSession(req);
    if (session) {
      const token = signHandoff({ access_code_id: session.access_code_id });
      return NextResponse.redirect(`${origin}/sso?sso=${encodeURIComponent(token)}`, 302);
    }
    return NextResponse.redirect(`${origin}/?sso=none`, 302);
  });
}
