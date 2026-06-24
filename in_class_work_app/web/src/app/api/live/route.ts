import { json, guard } from "@/lib/http";
import { getLiveSession, toClientLive } from "@/lib/sessions";
import { assertNoInstructorFields } from "@/lib/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/live (public, polled). Returns the current live question (stripped of
// instructor-only fields) or { live: false }.
export async function GET() {
  return guard(async () => {
    const now = Date.now();
    const session = await getLiveSession(now);
    if (!session) return json({ live: false, server_now: new Date(now).toISOString() });
    const payload = toClientLive(session, now);
    assertNoInstructorFields(payload); // defensive: no correct_choice may leak
    return json({ live: true, ...payload });
  });
}
