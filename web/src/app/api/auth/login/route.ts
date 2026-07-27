import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import {
  setAccountSessionCookie,
  clearAccountSessionCookie,
} from "@/lib/auth/session";
import { classifyIdentifierInput } from "@/lib/core/identifier";
import { resolveAccountByCode, markFirstLogin } from "@/lib/core/identity";
import { allowAuth, clientIp } from "@/lib/core/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/auth/login — code-only { code }. THE only unauthenticated write
// surface (FERPA de-identification plan §4.1). No identity fields are accepted;
// there is no signup and no email/GitHub recovery.
//
// The SERVER answers UNIFORMLY — ok / bad_code / rate_limited, nothing else —
// so nothing distinguishes a wrong-shape entry, a handle typed by mistake, an
// entry with excluded characters, or an unknown-but-well-formed code (code
// enumeration resistance). The CLIENT runs classifyIdentifierInput itself to
// show the helpful "that's your handle" / bad-character copy; the server never
// leaks which of those it was.
//
// On success: set the dso_session cookie (carries only the access_code_id) and
// stamp first_login_on once.
export async function POST(req: NextRequest) {
  return guard(async () => {
    // The looser AUTH limiter (120/10s/IP): a first-class rush behind one
    // campus NAT must not 429 legitimate students.
    if (!allowAuth(clientIp(req.headers))) return errorJson("rate_limited", 429);

    const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
    const raw = typeof body?.code === "string" ? body.code : "";

    // Only a well-formed CODE proceeds. Handle-shape / bad-chars / wrong-shape
    // all collapse to the SAME bad_code (uniform — see the header comment).
    const classified = classifyIdentifierInput(raw);
    if (classified.kind !== "code") return errorJson("bad_code", 401);

    const identity = await resolveAccountByCode(classified.value);
    if (!identity) return errorJson("bad_code", 401);

    // First successful login stamps first_login_on (once; the DB guard no-ops
    // thereafter).
    await markFirstLogin(identity.account_id);

    const res = json({ ok: true, identity });
    setAccountSessionCookie(res, { access_code_id: identity.access_code_id });
    return res;
  });
}

// DELETE /api/auth/login — sign out (clear the session cookie). The cookie is
// the only client-side session state, so this is the whole sign-out.
export async function DELETE() {
  const res = json({ ok: true });
  clearAccountSessionCookie(res);
  return res;
}
