import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { getServiceClient } from "@/lib/supabase";
import { getScheduleRows } from "@/lib/schedule-db";
import { REAL_SECTIONS, type RealSectionId } from "@/data/schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADVANCE_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// GET /api/admin/schedule — admin only. The DB advance schedule per real section
// (falls back to the code SCHEDULE constant for any section with no DB rows).
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const schedule = await getScheduleRows();
    return json({ ok: true, schedule });
  });
}

// POST /api/admin/schedule { section_id, entries: [{quiz_number, advance_at}] }
// — upsert the schedule rows for one section. Validates section + each entry.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const body = (await req.json().catch(() => null)) as
      | { section_id?: unknown; entries?: unknown }
      | null;

    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    if (!(REAL_SECTIONS as string[]).includes(sectionId)) {
      return errorJson("bad_section", 400);
    }

    if (!Array.isArray(body?.entries)) return errorJson("bad_request", 400);
    const rows: { section_id: string; quiz_number: number; advance_at: string; updated_at: string }[] = [];
    const now = new Date().toISOString();
    for (const raw of body.entries) {
      const e = raw as { quiz_number?: unknown; advance_at?: unknown };
      const quizNumber = Number(e?.quiz_number);
      const advanceAt = typeof e?.advance_at === "string" ? e.advance_at : "";
      if (!Number.isInteger(quizNumber) || quizNumber < 1 || quizNumber > 13) {
        return errorJson("bad_quiz_number", 400);
      }
      if (!ADVANCE_AT_RE.test(advanceAt)) return errorJson("bad_advance_at", 400);
      rows.push({
        section_id: sectionId,
        quiz_number: quizNumber,
        advance_at: advanceAt,
        updated_at: now,
      });
    }
    if (rows.length === 0) return errorJson("no_entries", 400);

    const db = getServiceClient();
    const { error } = await db
      .from("quiz_schedule")
      .upsert(rows, { onConflict: "section_id,quiz_number" });
    if (error) throw error;

    // Return the refreshed schedule so the UI can re-sync without a second fetch.
    const schedule = await getScheduleRows();
    return json({ ok: true, schedule, section_id: sectionId as RealSectionId });
  });
}
