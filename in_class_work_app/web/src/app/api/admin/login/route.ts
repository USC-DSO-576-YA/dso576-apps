import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { setAdminCookie, SUPER_ADMIN, type AdminScope } from "@/lib/auth";
import { safeEqual } from "@/lib/cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/login { username, password } — resolves a per-instructor SCOPE
// (§3.2/D2), sets the icw_admin cookie carrying { scope }:
//   * username 'admin' or empty -> legacy ADMIN_PASSWORD, scope 'all' (super-admin).
//   * username 'ps'             -> optional ADMIN_PASSWORD_PS, scope 'ps'.
//   * username 'ya'             -> ADMIN_PASSWORD_YA,          scope 'ya'.
// The username maps deterministically to the scope (no password-only trial
// matching). All comparisons are constant-time (safeEqual).
export async function POST(req: NextRequest) {
  return guard(async () => {
    const body = (await req.json().catch(() => null)) as
      | { username?: unknown; password?: unknown }
      | null;
    const username = typeof body?.username === "string" ? body.username.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    let expected: string | undefined;
    let scope: AdminScope;
    if (username === "ya") {
      expected = process.env.ADMIN_PASSWORD_YA;
      scope = "ya";
    } else if (username === "ps") {
      expected = process.env.ADMIN_PASSWORD_PS;
      scope = "ps";
    } else if (username === "admin" || username === "") {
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
