import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection, scopedSections } from "@/lib/core/sections";
import { listQuestions } from "@/lib/class/questions";
import { getOpenSessionRow } from "@/lib/class/sessions";
import { isLive } from "@/lib/class/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/class/state?section=<id> — drives the Live Class tab: the
// caller's SCOPE-FILTERED section picker, the shared question bank (course
// content — not section-scoped), and the open/live session FOR THE SELECTED
// SECTION. requireAdmin is the first line; the selected section must be in
// scope (403 otherwise).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const sectionId = req.nextUrl.searchParams.get("section") ?? "";

    const now = Date.now();
    const [sections, questions] = await Promise.all([
      scopedSections(admin.scope),
      listQuestions(true),
    ]);

    // No section selected yet: sections + bank so the UI can boot.
    if (!sectionId) {
      return json({
        ok: true,
        scope: admin.scope,
        server_now: new Date(now).toISOString(),
        sections,
        questions,
        live: null,
      });
    }
    if (!(await canActOnSection(admin.scope, sectionId))) {
      return errorJson("forbidden", 403);
    }

    const open = await getOpenSessionRow(sectionId);
    const live = open && isLive(open, now);
    return json({
      ok: true,
      scope: admin.scope,
      server_now: new Date(now).toISOString(),
      section_id: sectionId,
      sections,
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
