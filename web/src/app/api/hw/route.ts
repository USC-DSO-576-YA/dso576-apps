import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { getHomeworkForStudent } from "@/lib/hw/homework";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/hw — the signed-in student's ACTIVE homework week (their section's
// current quiz), personalized with THEIR repo name + GitHub link. hw = null is
// the §5d "No homework posted yet" state (no active module / no week row).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const hw = await getHomeworkForStudent(identity);
    return json({ ok: true, hw });
  });
}
