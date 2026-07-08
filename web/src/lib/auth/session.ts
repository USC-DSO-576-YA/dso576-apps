import type { NextRequest, NextResponse } from "next/server";
import { sign, verify, safeEqual } from "./cookies";
import { HttpError } from "../http";
import { resolveStudentById, type StudentIdentity } from "../core/identity";
import {
  isInstructorId,
  adminPasswordEnvVar,
  type InstructorId,
} from "../core/instructors";

// The ONE session layer (consolidation plan §3/§4). Students carry a signed
// `dso_session` cookie ({ access_code_id }); instructors carry `dso_admin`
// ({ scope }). Both are HMAC-signed with SESSION_SECRET (auth/cookies.ts).
// The cookie is the ONLY client-side session state — no localStorage caches.

export const SESSION_COOKIE = "dso_session";
export const ADMIN_COOKIE = "dso_admin";

/** ~120 days — a semester with slack. */
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 120;
const ADMIN_TTL_SECONDS = 60 * 60 * 24; // 24h; re-login after that

export interface StudentSession {
  access_code_id: string;
}

/** Admin scope: super-admin or one instructor (core/instructors.ts is the id list). */
export type AdminScope = "all" | InstructorId;

export interface AdminSession {
  scope: AdminScope;
}

const isProd = () => process.env.NODE_ENV === "production";

/** Read + verify the student session cookie (no DB). Null if absent/invalid. */
export function readStudentSession(req: NextRequest): StudentSession | null {
  const p = verify<StudentSession & { kind?: unknown }>(
    req.cookies.get(SESSION_COOKIE)?.value
  );
  if (!p || typeof p.access_code_id !== "string" || !p.access_code_id) return null;
  // Reject any token carrying `kind` — a tagged token (whatever mints it in the
  // future) must never stand in for a real session cookie.
  if ("kind" in p) return null;
  return { access_code_id: p.access_code_id };
}

/** Read + verify the admin cookie. Null if absent/invalid. */
export function readAdminSession(req: NextRequest): AdminSession | null {
  const p = verify<{ scope?: unknown; kind?: unknown }>(
    req.cookies.get(ADMIN_COOKIE)?.value
  );
  if (!p || typeof p.scope !== "string") return null;
  if ("kind" in p) return null;
  const scope = p.scope;
  if (scope !== "all" && !isInstructorId(scope)) return null;
  return { scope };
}

/**
 * Route guard: session cookie → DB identity, or throw a 401 that guard() turns
 * into { error: "unauthorized" }. Always resolves against the DB so a revoked
 * code stops working immediately.
 */
export async function requireStudent(req: NextRequest): Promise<StudentIdentity> {
  const session = readStudentSession(req);
  if (!session) throw new HttpError(401, "unauthorized");
  const identity = await resolveStudentById(session.access_code_id);
  if (!identity) throw new HttpError(401, "unauthorized");
  return identity;
}

/** Route guard: admin cookie → scope, or throw a 401. */
export function requireAdmin(req: NextRequest): AdminSession {
  const session = readAdminSession(req);
  if (!session) throw new HttpError(401, "unauthorized");
  return session;
}

/** Set the ~120-day student session cookie onto a response. */
export function setStudentSessionCookie(
  res: NextResponse,
  payload: StudentSession
): void {
  // The signed payload carries an `exp` matching the cookie expiry, so a token
  // replayed after expiry is rejected server-side even if the client kept the
  // cookie alive.
  res.cookies.set(SESSION_COOKIE, sign(payload, SESSION_TTL_SECONDS), {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

/** Clear the student session cookie (sign out). */
export function clearStudentSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function setAdminCookie(res: NextResponse, session: AdminSession): void {
  res.cookies.set(ADMIN_COOKIE, sign(session, ADMIN_TTL_SECONDS), {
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

export type AdminCredentialResult =
  | { ok: true; session: AdminSession }
  | { ok: false; error: "not_configured" | "invalid" };

/**
 * Admin credential mapping (username → scope, deterministic; no password-only
 * trial match). Derived from core/instructors.ts:
 *   'admin' or ''       + ADMIN_PASSWORD      → scope 'all' (super-admin)
 *   each INSTRUCTOR_ID  + ADMIN_PASSWORD_<ID> → scope <id>
 */
export function checkAdminCredentials(
  username: string,
  password: string
): AdminCredentialResult {
  const u = username.trim().toLowerCase();
  let expected: string | undefined;
  let scope: AdminScope;
  if (isInstructorId(u)) {
    expected = process.env[adminPasswordEnvVar(u)];
    scope = u;
  } else if (u === "" || u === "admin") {
    expected = process.env.ADMIN_PASSWORD;
    scope = "all";
  } else {
    return { ok: false, error: "invalid" };
  }
  if (!expected) return { ok: false, error: "not_configured" };
  if (!safeEqual(password, expected)) return { ok: false, error: "invalid" };
  return { ok: true, session: { scope } };
}
