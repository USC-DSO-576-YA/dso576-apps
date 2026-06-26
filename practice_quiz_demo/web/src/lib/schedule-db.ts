import { getServiceClient } from "./supabase";
import {
  SCHEDULE,
  REAL_SECTIONS,
  pacificWallClock,
  type RealSectionId,
} from "@/data/schedule";

// DB-backed quiz advance schedule (table `quiz_schedule`). The instructor edits
// these rows from the admin UI; the cron reads them to auto-advance sections.
//
// `advance_at` keeps the same Pacific WALL-CLOCK "YYYY-MM-DDTHH:MM" format as the
// code SCHEDULE constant, so the DST-safe lexicographic-compare approach in
// resolveActiveQuiz carries over unchanged. If a section has NO rows in the DB we
// fall back to the code SCHEDULE constant so nothing breaks pre-migration.

export interface ScheduleEntry {
  quiz_number: number;
  advance_at: string; // Pacific wall-clock "YYYY-MM-DDTHH:MM"
}

export type ScheduleBySection = Record<RealSectionId, ScheduleEntry[]>;

/** The code SCHEDULE constant reshaped into the DB row shape (the fallback). */
export function codeScheduleEntries(section: RealSectionId): ScheduleEntry[] {
  return SCHEDULE[section].map((s) => ({
    quiz_number: s.quiz_number,
    advance_at: s.at,
  }));
}

/**
 * Read all quiz_schedule rows, grouped by section (sorted by quiz_number). Any
 * real section with no DB rows falls back to the code SCHEDULE constant, so the
 * returned map always has a full entry list for every real section.
 */
export async function getScheduleRows(): Promise<ScheduleBySection> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("quiz_schedule")
    .select("section_id, quiz_number, advance_at")
    .order("section_id", { ascending: true })
    .order("quiz_number", { ascending: true });
  if (error) throw error;

  const bySection = {} as ScheduleBySection;
  for (const section of REAL_SECTIONS) bySection[section] = [];
  for (const row of data ?? []) {
    const sid = row.section_id as string;
    if ((REAL_SECTIONS as string[]).includes(sid)) {
      bySection[sid as RealSectionId].push({
        quiz_number: row.quiz_number as number,
        advance_at: row.advance_at as string,
      });
    }
  }
  // Fall back to the code constant for any section the DB has nothing for.
  for (const section of REAL_SECTIONS) {
    if (bySection[section].length === 0) {
      bySection[section] = codeScheduleEntries(section);
    }
  }
  return bySection;
}

/**
 * The quiz number a section should currently be on, given its schedule entries
 * and a Pacific wall-clock string. = the highest quiz whose advance_at has
 * passed; floors at 1. Same logic as resolveActiveQuiz, over DB rows.
 */
export function resolveActiveQuizFromEntries(
  entries: ScheduleEntry[],
  nowPacific: string = pacificWallClock()
): number {
  let active = 1;
  for (const e of [...entries].sort((a, b) => a.quiz_number - b.quiz_number)) {
    if (e.advance_at <= nowPacific) active = e.quiz_number;
  }
  return active;
}
