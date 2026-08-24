import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection, scopedSections } from "@/lib/core/sections";
import { listWeeks, upsertHomeworkWeek, type HomeworkWeekPatch } from "@/lib/hw/homework";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The admin Homework tab's week grid (plan §6).
//
//   GET  /api/admin/hw            → { sections } (scope-filtered picker)
//   GET  /api/admin/hw?section=X  → { sections, weeks } — ensureDefaultWeeks
//                                   runs on first view (listWeeks calls it)
//   PATCH /api/admin/hw           → { section_id, quiz_number, patch } — edit
//                                   one week's repo/Gradescope/instructions/dues
//
// requireAdmin is the FIRST line of both verbs; section scope (ps/ya own their
// sections, 'all' everything) is enforced before any read or write.

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const sections = await scopedSections(admin.scope);

    const sectionId = req.nextUrl.searchParams.get("section");
    if (!sectionId) return json({ ok: true, scope: admin.scope, sections });

    if (!(await canActOnSection(admin.scope, sectionId))) {
      return errorJson("forbidden", 403);
    }
    const weeks = await listWeeks(sectionId); // ensures defaults on first view
    return json({ ok: true, scope: admin.scope, sections, section_id: sectionId, weeks });
  });
}

export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      quiz_number?: unknown;
      patch?: unknown;
    } | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    const quizNumber = Number(body?.quiz_number);
    const patch = (body?.patch ?? null) as HomeworkWeekPatch | null;
    if (!sectionId || !Number.isInteger(quizNumber) || !patch || typeof patch !== "object") {
      return errorJson("bad_request", 400);
    }

    // Scope is re-enforced inside upsertHomeworkWeek (403 via HttpError).
    await upsertHomeworkWeek(admin.scope, sectionId, quizNumber, patch);
    const weeks = await listWeeks(sectionId);
    return json({ ok: true, weeks });
  });
}
