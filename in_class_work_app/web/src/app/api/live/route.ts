import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { getLiveSession, toClientLive } from "@/lib/sessions";
import { assertNoInstructorFields } from "@/lib/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/live (polled). Returns the current live question FOR THE STUDENT'S
// SECTION (stripped of instructor-only fields) or { live: false }. The student
// must be logged in (icw_session) so we know their section; if not, or their
// section is unresolved, we report not-authed so the client shows the code gate.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const now = Date.now();
    const s = readSession(req);
    if (!s) return json({ live: false, authed: false, server_now: new Date(now).toISOString() });
    if (!s.section_id) {
      return json({ live: false, authed: true, section_known: false, server_now: new Date(now).toISOString() });
    }
    const session = await getLiveSession(now, s.section_id);
    if (!session) {
      return json({ live: false, authed: true, section_known: true, server_now: new Date(now).toISOString() });
    }
    const payload = toClientLive(session, now);
    assertNoInstructorFields(payload); // defensive: no correct_choice may leak
    return json({ live: true, authed: true, section_known: true, ...payload });
  });
}
