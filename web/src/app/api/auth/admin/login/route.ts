import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { checkAdminCredentials, setAdminCookie } from "@/lib/auth/session";
import { allow, clientIp } from "@/lib/core/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/auth/admin/login { username, password } — resolve a SCOPE from the
// username, constant-time compare the matching password, set dso_admin { scope }.
//   username 'admin' or empty -> ADMIN_PASSWORD    -> scope 'all' (super-admin)
//   username 'ps'             -> ADMIN_PASSWORD_PS -> scope 'ps'
//   username 'ya'             -> ADMIN_PASSWORD_YA -> scope 'ya'
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!allow(clientIp(req.headers))) return errorJson("rate_limited", 429);

    const body = (await req.json().catch(() => null)) as
      | { username?: unknown; password?: unknown }
      | null;
    const username = typeof body?.username === "string" ? body.username : "";
    const password = typeof body?.password === "string" ? body.password : "";

    const result = checkAdminCredentials(username, password);
    if (!result.ok) {
      if (result.error === "not_configured") {
        return errorJson("admin_not_configured", 500);
      }
      return errorJson("invalid_password", 401);
    }

    const res = json({ ok: true, scope: result.session.scope });
    setAdminCookie(res, result.session);
    return res;
  });
}
