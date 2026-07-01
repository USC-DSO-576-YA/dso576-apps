import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { setAdminCookie } from "@/lib/auth";
import { safeEqual } from "@/lib/cookies";
import { SUPER_ADMIN, type AdminScope } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/login { username, password } — resolve a SCOPE from the
// username, constant-time compare the matching password, set pq_admin { scope }.
//   username 'admin' or empty -> ADMIN_PASSWORD    -> scope 'all'  (super-admin)
//   username 'ps'             -> ADMIN_PASSWORD_PS  -> scope 'ps'   (optional)
//   username 'ya'             -> ADMIN_PASSWORD_YA  -> scope 'ya'
// The username maps deterministically to the scope (no password-only trial match).
export async function POST(req: NextRequest) {
  return guard(async () => {
    const body = (await req.json().catch(() => null)) as
      | { username?: unknown; password?: unknown }
      | null;
    const username = (typeof body?.username === "string" ? body.username : "")
      .trim()
      .toLowerCase();
    const password = typeof body?.password === "string" ? body.password : "";

    let expected: string | undefined;
    let scope: AdminScope;
    if (username === "ya") {
      expected = process.env.ADMIN_PASSWORD_YA;
      scope = "ya";
    } else if (username === "ps") {
      expected = process.env.ADMIN_PASSWORD_PS;
      scope = "ps";
    } else if (username === "" || username === "admin") {
      expected = process.env.ADMIN_PASSWORD;
      scope = SUPER_ADMIN;
    } else {
      return errorJson("invalid_password", 401);
    }

    if (!expected) return errorJson("admin_not_configured", 500);
    if (!safeEqual(password, expected)) return errorJson("invalid_password", 401);

    const res = json({ ok: true, scope });
    setAdminCookie(res, scope);
    return res;
  });
}
