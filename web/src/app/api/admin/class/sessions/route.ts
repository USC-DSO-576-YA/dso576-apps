import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { scopedSectionIds } from "@/lib/core/sections";
import { listSessions } from "@/lib/class/sessions";
import { isLive } from "@/lib/class/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/class/sessions — past + current sessions for the caller's
// in-scope sections (all for the super-admin), newest first, with submission
// counts. Drives the Sessions table + CSV export picker.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const now = Date.now();
    const sectionIds = await scopedSectionIds(admin.scope); // null = super-admin (all)
    const sessions = await listSessions(sectionIds);
    return json({
      ok: true,
      sessions: sessions.map((s) => ({
        id: s.id,
        section_id: s.section_id,
        title: s.question_title,
        slug: s.question_slug,
        label: s.label,
        is_warmup: s.is_warmup,
        opened_at: s.opened_at,
        closes_at: s.closes_at,
        closed_at: s.closed_at,
        live: isLive(s, now),
        submission_count: s.submission_count,
      })),
    });
  });
}
