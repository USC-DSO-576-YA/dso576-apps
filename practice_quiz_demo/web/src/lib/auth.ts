import type { NextRequest, NextResponse } from "next/server";
import { sign, verify } from "./cookies";

// Cookie-based auth helpers. Tokens are HMAC-signed (cookies.ts). We read from
// the request and write onto the response, avoiding next/headers async quirks.

export const SESSION_COOKIE = "pq_session";
export const ADMIN_COOKIE = "pq_admin";

export interface SessionPayload {
  access_code_id: string;
  week_id: string;
}

const isProd = () => process.env.NODE_ENV === "production";

export function readSession(req: NextRequest): SessionPayload | null {
  return verify<SessionPayload>(req.cookies.get(SESSION_COOKIE)?.value);
}

export function readAdmin(req: NextRequest): boolean {
  const p = verify<{ admin: boolean }>(req.cookies.get(ADMIN_COOKIE)?.value);
  return p?.admin === true;
}

export function setSessionCookie(
  res: NextResponse,
  payload: SessionPayload,
  expires: Date
): void {
  res.cookies.set(SESSION_COOKIE, sign(payload), {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export function setAdminCookie(res: NextResponse): void {
  res.cookies.set(ADMIN_COOKIE, sign({ admin: true }), {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    // Admin sessions last a day; re-login after that.
    maxAge: 60 * 60 * 24,
  });
}
