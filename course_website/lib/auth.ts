import type { NextRequest, NextResponse } from "next/server";
import { sign, verify } from "./cookies";
import type { AdminScope } from "./adminScope";

// Cookie-based ADMIN auth for the setup site. Mirrors the quiz + in-class apps'
// auth.ts (same signed-{scope} shape, same SESSION_SECRET), so the SAME logins
// work across all three apps. This site has no student session — admin only.

export const ADMIN_COOKIE = "cw_admin";

/** Admin cookie payload. `scope` is 'all' (super-admin) or an instructor_id ('ps' | 'ya'). */
export interface AdminPayload {
  scope: AdminScope;
}

const isProd = () => process.env.NODE_ENV === "production";

/** Returns the admin's scope, or null if unauthenticated. */
export function readAdmin(req: NextRequest): AdminPayload | null {
  const p = verify<{ scope?: unknown; kind?: unknown }>(req.cookies.get(ADMIN_COOKIE)?.value);
  if (!p || typeof p.scope !== "string" || !p.scope) return null;
  // Reject any token carrying a `kind` (e.g. an admin_handoff ticket). A real
  // admin cookie is a bare { scope }; a 60s hand-off ticket must NOT be accepted
  // as a full admin cookie even though it also carries a valid `scope`.
  if ("kind" in p) return null;
  return { scope: p.scope };
}

const ADMIN_TTL_SECONDS = 60 * 60 * 24; // 24h

export function setAdminCookie(res: NextResponse, scope: AdminScope): void {
  res.cookies.set(ADMIN_COOKIE, sign({ scope }, ADMIN_TTL_SECONDS), {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    // Admin sessions last a day; re-login after that.
    maxAge: ADMIN_TTL_SECONDS,
  });
}

/** Clear the admin cookie (logout). */
export function clearAdminCookie(res: NextResponse): void {
  res.cookies.set(ADMIN_COOKIE, "", {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
