import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { listSections, setSectionQuiz } from "@/lib/admin";
import { loadRealSections, isInScope, sectionsInScope } from "@/lib/sections";
import { getScheduleRows, resolveActiveQuizFromEntries } from "@/lib/schedule-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/sections — admin only, SCOPED. Each in-scope section + its
// current quiz, plus the quiz the DB schedule says it should be on now (so the UI
// can flag divergence). Reads the same quiz_schedule rows the Schedule tab shows.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const sections = sectionsInScope(admin.scope, await listSections());
    const realSections = sectionsInScope(admin.scope, await loadRealSections());
    const rows = await getScheduleRows(realSections);
    const scheduled: Record<string, number> = {};
    for (const s of realSections) {
      if (rows[s.id]) scheduled[s.id] = resolveActiveQuizFromEntries(rows[s.id]);
    }
    return json({ ok: true, sections, scheduled });
  });
}

// POST /api/admin/sections { section_id, quiz_number } — set a section's quiz.
// Scoped: allowed iff scope 'all' OR target.instructor_id === scope OR NULL.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as
      | { section_id?: unknown; quiz_number?: unknown }
      | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    const quizNumber = Number(body?.quiz_number);
    if (!sectionId || !Number.isInteger(quizNumber) || quizNumber < 1 || quizNumber > 13) {
      return errorJson("bad_request", 400);
    }

    const target = (await listSections()).find((s) => s.id === sectionId);
    if (!target) return errorJson("bad_section", 400);
    if (!isInScope(admin.scope, target)) return errorJson("forbidden", 403);

    const r = await setSectionQuiz(sectionId, quizNumber, {
      trigger: "manual",
      actor: admin.scope,
    });
    if (!r.ok) return errorJson(r.error ?? "bad_request", 400);
    return json({ ok: true });
  });
}
