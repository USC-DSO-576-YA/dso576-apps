import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { getSession, getSubmissionByIdentity } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/my-submission?session=<id> — the AUTHENTICATED student's saved
// responses for a session, so a reload re-populates the form. Identity is the
// access_code_id from the session cookie (§3.3), not a typed name.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const s = readSession(req);
    if (!s) return errorJson("unauthorized", 401);
    const sessionId = new URL(req.url).searchParams.get("session") ?? "";
    if (!sessionId) return json({ found: false });

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);

    const sub = await getSubmissionByIdentity(sessionId, s.access_code_id);
    if (!sub) return json({ found: false });
    return json({
      found: true,
      responses: sub.responses,
      submitted: sub.submitted_at != null,
    });
  });
}
