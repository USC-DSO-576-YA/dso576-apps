import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { getLiveSession, toClientLive } from "@/lib/class/sessions";
import { assertNoInstructorFields } from "@/lib/class/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/class/live (polled). Returns the current live question FOR THE
// STUDENT'S SECTION (stripped of instructor-only fields) or { live: false }.
// Signed out → 401 (the client renders the shared SignInCard); the old app's
// authed/anon flags died with the anonymous gate.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const now = Date.now();
    if (!identity.section_id) {
      return json({ ok: true, live: false, section_known: false, server_now: new Date(now).toISOString() });
    }
    const session = await getLiveSession(now, identity.section_id);
    if (!session) {
      return json({ ok: true, live: false, section_known: true, server_now: new Date(now).toISOString() });
    }
    const payload = toClientLive(session, now);
    assertNoInstructorFields(payload); // defensive: no correct_choice may leak
    return json({ ok: true, live: true, section_known: true, ...payload });
  });
}
