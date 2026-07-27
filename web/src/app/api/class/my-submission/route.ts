import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { getSession, getSubmissionByAccount } from "@/lib/class/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/class/my-submission?session=<id> — the AUTHENTICATED student's saved
// responses for a session, so a reload re-populates the form. Identity is the
// account_id resolved from the session cookie.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const sessionId = new URL(req.url).searchParams.get("session") ?? "";
    if (!sessionId) return json({ ok: true, found: false });

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);

    const sub = await getSubmissionByAccount(sessionId, identity.account_id);
    if (!sub) return json({ ok: true, found: false });
    return json({
      ok: true,
      found: true,
      responses: sub.responses,
      submitted: sub.submitted_at != null,
    });
  });
}
