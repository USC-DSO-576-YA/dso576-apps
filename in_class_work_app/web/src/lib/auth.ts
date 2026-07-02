// Cookie-based auth for the in-class app. Two identities live here:
//   * STUDENT session (icw_session) — NEW in the multi-instructor migration.
//     Mirrors the quiz app's auth.ts: an HMAC-signed { access_code_id } (plus a
//     cached section_id so per-request section scoping needs no upstream call).
//   * ADMIN session (icw_admin) — now carries a SCOPE ('all' super-admin, or an
//     instructor_id like 'ps'/'ya') instead of a bare { admin:true } (§3.2/D2).
//
// Tokens are HMAC-signed (cookies.ts). We read from the request and write onto
// the response, avoiding next/headers async quirks. This file is deliberately
// NOT byte-identical with the quiz app's auth.ts (cookie names + TTLs differ);
// only cookies.ts is copy-synced.
import type { NextRequest, NextResponse } from "next/server";
import { sign, verify } from "./cookies";

export const SESSION_COOKIE = "icw_session";
export const ADMIN_COOKIE = "icw_admin";

// The student's identity for this app. `section_id` is resolved once at login
// (from the quiz app's /api/resolve-code) and cached in the signed cookie so
// every submit/live request can scope by section without a per-request upstream
// hop. `access_code_id` is the authoritative identity key.
export interface SessionPayload {
  access_code_id: string;
  section_id?: string;
  student_id?: string; // cached from resolve-code at login, for the CSV (avoids a per-save upstream hop)
}

// Admin scope: SUPER_ADMIN is the super-admin (legacy ADMIN_PASSWORD); otherwise
// an instructor_id. A scoped admin sees their own sections plus the shared
// (instructor_id IS NULL) bucket; the super-admin sees everything. Kept identical
// to the quiz app's AdminScope/SUPER_ADMIN (R2).
export const SUPER_ADMIN = "all";
export type AdminScope = typeof SUPER_ADMIN | string; // 'all' (super-admin) | instructor_id
export interface AdminPayload {
  scope: AdminScope;
}

const isProd = () => process.env.NODE_ENV === "production";

// --- Student session ---------------------------------------------------------

export function readSession(req: NextRequest): SessionPayload | null {
  const p = verify<SessionPayload & { kind?: unknown }>(req.cookies.get(SESSION_COOKIE)?.value);
  if (!p || typeof p.access_code_id !== "string" || !p.access_code_id) return null;
  // S3: reject any token carrying `kind`. Cross-app SSO hand-off tokens are minted
  // with kind:"handoff" (cookies.ts); they must NOT be accepted as a full session
  // cookie, so a leaked/replayed hand-off ticket can't stand in for a real login.
  // TODO: enforce single-use hand-off via a jti/nonce store (deferred).
  if ("kind" in p) return null;
  return {
    access_code_id: p.access_code_id,
    section_id: typeof p.section_id === "string" ? p.section_id : undefined,
    student_id: typeof p.student_id === "string" ? p.student_id : undefined,
  };
}

export function setSessionCookie(res: NextResponse, payload: SessionPayload, expires: Date): void {
  // The signed payload carries an `exp` matching the cookie expiry, so a token
  // replayed after expiry is rejected server-side even if the client kept it.
  const ttlSeconds = Math.max(0, Math.floor((expires.getTime() - Date.now()) / 1000));
  res.cookies.set(SESSION_COOKIE, sign(payload, ttlSeconds), {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

// --- Admin session -----------------------------------------------------------

export function readAdmin(req: NextRequest): AdminPayload | null {
  const p = verify<AdminPayload & { kind?: unknown }>(req.cookies.get(ADMIN_COOKIE)?.value);
  if (!p || typeof p.scope !== "string" || !p.scope) return null;
  // Reject any token carrying a `kind` (e.g. an admin_handoff ticket). A real
  // admin cookie is a bare { scope }; a 60s hand-off ticket must NOT be accepted
  // as a full admin cookie even though it also carries a valid `scope`.
  if ("kind" in p) return null;
  return { scope: p.scope };
}

// Admin sessions last a week so re-login mid-lecture is rare.
const ADMIN_TTL_SECONDS = 60 * 60 * 24 * 7;

export function setAdminCookie(res: NextResponse, scope: AdminScope): void {
  res.cookies.set(ADMIN_COOKIE, sign({ scope }, ADMIN_TTL_SECONDS), {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    maxAge: ADMIN_TTL_SECONDS,
  });
}

export function clearAdminCookie(res: NextResponse): void {
  res.cookies.set(ADMIN_COOKIE, "", {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
