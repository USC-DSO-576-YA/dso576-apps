import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { getHomeworkForStudent } from "@/lib/hw/homework";
import { getLiveSession } from "@/lib/class/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/hw — the signed-in student's ACTIVE homework week (their section's
// current quiz), personalized with THEIR repo name + GitHub link. hw = null is
// the §5d "No homework posted yet" state (no active module / no week row).
//
// Also carries `live_class: { open }` — the /hw "a live question is open"
// banner flag. This is ROUTE-layer composition (lib/hw must never import
// lib/class — layers.test.ts): the route calls lib/class's getLiveSession for
// the student's section and forwards ONLY the boolean. Nothing about the
// question (title/prompt/fields, let alone correct_choice) may ride along —
// /class is where the question itself is served, stripped.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const [hw, liveSession] = await Promise.all([
      getHomeworkForStudent(identity),
      identity.section_id ? getLiveSession(Date.now(), identity.section_id) : null,
    ]);
    return json({ ok: true, hw, live_class: { open: liveSession !== null } });
  });
}
