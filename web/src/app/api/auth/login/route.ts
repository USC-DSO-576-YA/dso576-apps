import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import {
  setStudentSessionCookie,
  clearStudentSessionCookie,
} from "@/lib/auth/session";
import {
  resolveStudentByCode,
  resolveStudentByEmailGithub,
} from "@/lib/core/identity";
import { allowAuth, clientIp } from "@/lib/core/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND_MESSAGE = "No account found — get set up here →";
const ROSTER_LOCKED_MESSAGE =
  "Rosters are final — check your email for your access code, or ask your instructor.";

// POST /api/auth/login — body { code } OR { email, github_username }.
// Sets the dso_session cookie on success. Rate-limited; unknown code and
// unknown email+GitHub return the SAME guidance (uniform — no probing which
// half was wrong); a locked roster gets the distinct phase-2 message.
export async function POST(req: NextRequest) {
  return guard(async () => {
    // The looser AUTH limiter (120/10s/IP): a first-class rush behind one
    // campus NAT must not 429 legitimate students.
    if (!allowAuth(clientIp(req.headers))) return errorJson("rate_limited", 429);

    const body = (await req.json().catch(() => null)) as
      | { code?: unknown; email?: unknown; github_username?: unknown }
      | null;
    if (!body) return errorJson("bad_body", 400);

    if (typeof body.code === "string" && body.code.trim()) {
      const identity = await resolveStudentByCode(body.code);
      if (!identity) {
        return json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 401);
      }
      const res = json({ ok: true, identity });
      setStudentSessionCookie(res, { access_code_id: identity.access_code_id });
      return res;
    }

    if (typeof body.email === "string" && typeof body.github_username === "string") {
      const result = await resolveStudentByEmailGithub(body.email, body.github_username);
      if (result.status === "roster_locked") {
        return json({ error: "roster_locked", message: ROSTER_LOCKED_MESSAGE }, 403);
      }
      if (result.status === "not_found") {
        return json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 401);
      }
      const res = json({ ok: true, identity: result.identity });
      setStudentSessionCookie(res, { access_code_id: result.identity.access_code_id });
      return res;
    }

    return errorJson("bad_body", 400);
  });
}

// DELETE /api/auth/login — sign out (clear the session cookie). The cookie is
// the only client-side session state, so this is the whole sign-out.
export async function DELETE() {
  const res = json({ ok: true });
  clearStudentSessionCookie(res);
  return res;
}
