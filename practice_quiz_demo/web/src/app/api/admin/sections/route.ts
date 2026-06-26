import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { listSections, setSectionQuiz } from "@/lib/admin";
import { REAL_SECTIONS, type RealSectionId } from "@/data/schedule";
import { getScheduleRows, resolveActiveQuizFromEntries } from "@/lib/schedule-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/sections — admin only. Each section + its current quiz, plus the
// quiz the DB schedule says it should be on now (so the UI can flag divergence).
// Reads the same quiz_schedule rows the Schedule tab edits, so they stay in sync.
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const sections = await listSections();
    const rows = await getScheduleRows();
    const scheduled = Object.fromEntries(
      REAL_SECTIONS.map((s) => [s, resolveActiveQuizFromEntries(rows[s])])
    ) as Record<RealSectionId, number>;
    return json({ ok: true, sections, scheduled });
  });
}

// POST /api/admin/sections { section_id, quiz_number } — set a section's quiz.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const body = (await req.json().catch(() => null)) as
      | { section_id?: unknown; quiz_number?: unknown }
      | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    const quizNumber = Number(body?.quiz_number);
    if (!sectionId || !Number.isInteger(quizNumber) || quizNumber < 1 || quizNumber > 13) {
      return errorJson("bad_request", 400);
    }
    const r = await setSectionQuiz(sectionId, quizNumber);
    if (!r.ok) return errorJson(r.error ?? "bad_request", 400);
    return json({ ok: true });
  });
}
