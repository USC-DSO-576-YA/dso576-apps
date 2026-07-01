import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { getScheduleRows } from "@/lib/schedule-db";
import { loadRealSections, sectionsInScope } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/schedule — admin only, SCOPED, READ-ONLY. Each in-scope
// section's advance schedule: the (instructor_id, meeting_days) quiz_schedule rows
// with `advance_at` composed as `quiz_date @ section.meeting_time`. Editing the
// schedule is done OFFLINE via data/quiz_schedule.csv + the sync script (plan
// §4/D6); there is no in-app date editor, so there is no POST here.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const realSections = sectionsInScope(admin.scope, await loadRealSections());
    const schedule = await getScheduleRows(realSections);
    return json({ ok: true, schedule });
  });
}
