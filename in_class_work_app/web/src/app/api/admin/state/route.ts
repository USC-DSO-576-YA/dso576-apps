import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { canActOnSection } from "@/lib/adminScope";
import { listQuestions } from "@/lib/questions";
import { getOpenSessionRow } from "@/lib/sessions";
import { isLive } from "@/lib/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/state?section=<id> — the shared question bank (unscoped; course
// content, §3.3) plus the current open/live session FOR THE SELECTED SECTION.
// Drives the admin "Run" tab. The question bank is NOT section-scoped; only the
// live session is.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const sectionId = new URL(req.url).searchParams.get("section") ?? "";

    const now = Date.now();
    const questions = await listQuestions(true);

    // No section selected yet: return the (shared) questions so the UI can load.
    if (!sectionId) {
      return json({ server_now: new Date(now).toISOString(), questions, live: null });
    }
    if (!(await canActOnSection(admin.scope, sectionId))) return errorJson("forbidden_section", 403);

    const open = await getOpenSessionRow(sectionId);
    const live = open && isLive(open, now);
    return json({
      server_now: new Date(now).toISOString(),
      section_id: sectionId,
      questions,
      live: live
        ? {
            session_id: open!.id,
            section_id: open!.section_id,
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
