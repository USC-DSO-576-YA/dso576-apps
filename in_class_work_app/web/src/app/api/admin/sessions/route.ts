import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { scopedSectionIds } from "@/lib/adminScope";
import { listSessions } from "@/lib/sessions";
import { isLive } from "@/lib/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/sessions — past + current sessions for the caller's in-scope
// sections (all for the super-admin), reverse-chronological, with submission
// counts. Drives the export picker.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const now = Date.now();
    const sectionIds = await scopedSectionIds(admin.scope); // null = super-admin (all)
    const sessions = await listSessions(sectionIds);
    return json({
      sessions: sessions.map((s) => ({
        id: s.id,
        section_id: s.section_id,
        title: s.question_title,
        slug: s.question_slug,
        label: s.label,
        opened_at: s.opened_at,
        closes_at: s.closes_at,
        closed_at: s.closed_at,
        live: isLive(s, now),
        submission_count: s.submission_count,
      })),
    });
  });
}
