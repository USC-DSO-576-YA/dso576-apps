import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { listQuestions } from "@/lib/questions";
import { getOpenSessionRow } from "@/lib/sessions";
import { isLive } from "@/lib/live";
import { rosterNames } from "@/lib/roster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/state — questions (incl. archived), roster size, and the
// current open/live session summary. Drives the admin "Run" tab.
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const now = Date.now();
    const [questions, open] = await Promise.all([listQuestions(true), getOpenSessionRow()]);
    const live = open && isLive(open, now);
    return json({
      server_now: new Date(now).toISOString(),
      roster_size: rosterNames().length,
      questions,
      live: live
        ? {
            session_id: open!.id,
            title: open!.question_title,
            slug: open!.question_slug,
            label: open!.label,
            opened_at: open!.opened_at,
            closes_at: open!.closes_at,
          }
        : null,
    });
  });
}
