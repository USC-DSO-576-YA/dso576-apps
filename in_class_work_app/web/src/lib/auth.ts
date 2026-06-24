// Ported from practice_quiz_demo/web/src/lib/auth.ts — admin-only (this app has
// no per-student session; students submit by name). Cookie renamed pq_admin ->
// icw_admin so the two apps' cookies never collide.
import type { NextRequest, NextResponse } from "next/server";
import { sign, verify } from "./cookies";

export const ADMIN_COOKIE = "icw_admin";

const isProd = () => process.env.NODE_ENV === "production";

export function readAdmin(req: NextRequest): boolean {
  const p = verify<{ admin: boolean }>(req.cookies.get(ADMIN_COOKIE)?.value);
  return p?.admin === true;
}

// Admin sessions last a week so re-login mid-lecture is rare.
const ADMIN_TTL_SECONDS = 60 * 60 * 24 * 7;

export function setAdminCookie(res: NextResponse): void {
  res.cookies.set(ADMIN_COOKIE, sign({ admin: true }, ADMIN_TTL_SECONDS), {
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
