import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { setAccountSessionCookie } from "@/lib/auth/session";
import { signupAccount } from "@/lib/core/identity";
import { allowAuth, clientIp } from "@/lib/core/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/auth/signup { name, email, section_id, github_username }
// THE one signup seam (plan §3): create student + mint code + set the session
// cookie. Returns the raw code exactly once — it is never re-sent except via
// GET /api/auth/my-code for the signed-in owner. Rate-limited; error responses
// stay within the designed guidance (an existing email gets the sign-in nudge,
// nothing more).
export async function POST(req: NextRequest) {
  return guard(async () => {
    // The looser AUTH limiter (120/10s/IP): a first-class rush behind one
    // campus NAT must not 429 legitimate students.
    if (!allowAuth(clientIp(req.headers))) return errorJson("rate_limited", 429);

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return errorJson("bad_body", 400);

    const result = await signupAccount(body);
    if (!result.ok) {
      if (result.error === "email_exists") {
        return json(
          {
            error: "email_exists",
            message:
              "That email already has an account — sign in with your access code, or use 'Lost your code?' with your email + GitHub username. Still stuck? Email your instructor.",
          },
          409
        );
      }
      if (result.error === "enrollment_closed") {
        return json(
          {
            error: "enrollment_closed",
            message:
              "Rosters are final — check your email for your access code, or ask your instructor.",
          },
          403
        );
      }
      return errorJson(result.error, 400);
    }

    const res = json({ ok: true, identity: result.identity, code: result.code });
    setAccountSessionCookie(res, { access_code_id: result.identity.access_code_id });
    return res;
  });
}
