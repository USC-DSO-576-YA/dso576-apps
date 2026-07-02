import type { NextRequest, NextResponse } from "next/server";
import { sign, verify } from "./cookies";
import type { AdminScope } from "./sections";

// Cookie-based auth helpers. Tokens are HMAC-signed (cookies.ts). We read from
// the request and write onto the response, avoiding next/headers async quirks.

export const SESSION_COOKIE = "pq_session";
export const ADMIN_COOKIE = "pq_admin";

export interface SessionPayload {
  access_code_id: string;
}

/** Admin cookie payload (multi-instructor, plan §3.2/D2). `scope` is 'all'
 *  (super-admin) or an instructor_id ('ps' | 'ya'). */
export interface AdminPayload {
  scope: AdminScope;
}

const isProd = () => process.env.NODE_ENV === "production";

export function readSession(req: NextRequest): SessionPayload | null {
  const p = verify<SessionPayload & { kind?: unknown }>(req.cookies.get(SESSION_COOKIE)?.value);
  if (!p) return null;
  // S3: reject any token carrying `kind`. Cross-app SSO hand-off tokens are minted
  // with kind:"handoff" (cookies.ts); they must NOT be accepted as a full session
  // cookie, so a leaked/replayed hand-off ticket can't stand in for a real login.
  // TODO: enforce single-use hand-off via a jti/nonce store (deferred).
  if ("kind" in p) return null;
  return { access_code_id: p.access_code_id };
}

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

export function setSessionCookie(
  res: NextResponse,
  payload: SessionPayload,
  expires: Date
): void {
  // The signed payload carries an `exp` matching the cookie expiry, so a token
  // replayed after the module closes is rejected server-side even if the client
  // kept the cookie alive.
  const ttlSeconds = Math.max(
    0,
    Math.floor((expires.getTime() - Date.now()) / 1000)
  );
  res.cookies.set(SESSION_COOKIE, sign(payload, ttlSeconds), {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    expires,
  });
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
