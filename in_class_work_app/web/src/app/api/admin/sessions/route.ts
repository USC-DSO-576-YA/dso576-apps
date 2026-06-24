import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { listSessions } from "@/lib/sessions";
import { isLive } from "@/lib/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/sessions — past + current sessions, reverse-chronological,
// with submission counts. Drives the export picker.
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const now = Date.now();
    const sessions = await listSessions();
    return json({
      sessions: sessions.map((s) => ({
        id: s.id,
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
