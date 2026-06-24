import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { getSession, getSubmissionByIdentity } from "@/lib/sessions";
import { resolveIdentity } from "@/lib/roster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/my-submission?session=<id>&name=<name> (public).
// Returns the student's saved responses for a session so a reload re-populates
// the form. Identity is derived server-side (roster match), so the client only
// needs to pass the typed name.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const url = new URL(req.url);
    const sessionId = url.searchParams.get("session") ?? "";
    const name = url.searchParams.get("name") ?? "";
    if (!sessionId || !name.trim()) return json({ found: false });

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);

    const identity = resolveIdentity(name);
    const sub = await getSubmissionByIdentity(sessionId, identity.identity_key);
    if (!sub) return json({ found: false });
    return json({
      found: true,
      responses: sub.responses,
      submitted: sub.submitted_at != null,
    });
  });
}
