import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { getSession, getSubmissionByStudent } from "@/lib/class/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/class/my-submission?session=<id> — the AUTHENTICATED student's saved
// responses for a session, so a reload re-populates the form. Identity is the
// student_id resolved from the session cookie.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const sessionId = new URL(req.url).searchParams.get("session") ?? "";
    if (!sessionId) return json({ ok: true, found: false });

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);

    const sub = await getSubmissionByStudent(sessionId, identity.student_id);
    if (!sub) return json({ ok: true, found: false });
    return json({
      ok: true,
      found: true,
      responses: sub.responses,
      submitted: sub.submitted_at != null,
    });
  });
}
