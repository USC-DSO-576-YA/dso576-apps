// The admin Quizzes tab's data (plan §6): per-section Current quiz vs
// *Schedule says*, with a divergence flag. The computation is a pure function
// (buildQuizStatusRows) over already-loaded inputs so it unit-tests without a
// DB; loadQuizStatus is the thin DB-backed composition the route calls.

import type { RealSection } from "../core/sections";
import { scopedSections, type AdminScope } from "../core/sections";
import { currentModuleBySection, type CurrentModuleInfo } from "./advance";
import { pacificWallClock } from "./schedule";
import {
  getScheduleRows,
  resolveActiveQuizFromEntries,
  type ScheduleBySection,
  type ScheduleEntry,
} from "./schedule-db";

export interface QuizStatusRow {
  section_id: string;
  label: string;
  instructor_name: string | null;
  meeting_days: string | null;
  meeting_time: string | null;
  current: number | null; // section's current quiz (null = not set)
  scheduled: number | null; // what the schedule says it should be (null = no schedule)
  diverges: boolean; // scheduled != null && scheduled !== current
  /** A REAL (instructor-owned) section whose schedule can't resolve — e.g.
   *  null/malformed meeting_time or an unseeded track with no code fallback.
   *  schedule-db silently skips these, so the cron AND the lazy self-heal
   *  will NEVER auto-advance it. Surfaced loudly in the Quizzes tab. */
  schedule_unresolvable: boolean;
  /** The OWNER-PREFIXED slug of the module this section is actually serving —
   *  "ya-quiz-01" vs "ps-quiz-01" (202620). Null when no module is set. The
   *  quiz NUMBER alone is ambiguous once instructors have their own variants,
   *  so the console shows this name. */
  current_slug: string | null;
  /** Whose content the section is serving: "owned" = this section's own
   *  instructor authored it; "default" = fell back to DEFAULT_CONTENT_OWNER's
   *  bank because they have not authored this quiz number. Surfaced so a
   *  fallback is VISIBLE rather than looking like the instructor's own work. */
  current_tier: "owned" | "default" | null;
}

/**
 * Pure divergence computation: one row per section, Current vs Schedule-says.
 * A section without schedule entries gets scheduled=null and never "diverges"
 * — there is nothing to diverge from. For the shared/debug bucket that is
 * normal; for an instructor-owned REAL section it means the schedule is
 * unresolvable (never auto-advances), flagged via schedule_unresolvable.
 */
export function buildQuizStatusRows(
  sections: Pick<
    RealSection,
    "id" | "label" | "instructor_id" | "instructor_name" | "meeting_days" | "meeting_time"
  >[],
  current: Map<string, CurrentModuleInfo | null>,
  schedule: ScheduleBySection,
  nowPacific: string
): QuizStatusRow[] {
  return sections.map((s) => {
    const entries: ScheduleEntry[] | undefined = schedule[s.id];
    const scheduled =
      entries && entries.length > 0
        ? resolveActiveQuizFromEntries(entries, nowPacific)
        : null;
    const mod = current.get(s.id) ?? null;
    const cur = mod?.quiz_number ?? null;
    return {
      section_id: s.id,
      label: s.label,
      instructor_name: s.instructor_name,
      meeting_days: s.meeting_days,
      meeting_time: s.meeting_time,
      current: cur,
      scheduled,
      diverges: scheduled !== null && scheduled !== cur,
      schedule_unresolvable: scheduled === null && s.instructor_id !== null,
      current_slug: mod?.slug ?? null,
      current_tier: mod
        ? mod.instructor_id === s.instructor_id
          ? "owned"
          : "default"
        : null,
    };
  });
}

export interface QuizStatus {
  rows: QuizStatusRow[];
  /** Per-section advance entries (scope-filtered) for the read-only schedule view. */
  schedule: ScheduleBySection;
  now_pacific: string;
}

/** DB-backed status for the caller's in-scope sections. */
export async function loadQuizStatus(scope: AdminScope): Promise<QuizStatus> {
  const sections = await scopedSections(scope);
  const [current, schedule] = await Promise.all([
    currentModuleBySection(),
    getScheduleRows(sections),
  ]);
  const nowPacific = pacificWallClock();
  const inScopeIds = new Set(sections.map((s) => s.id));
  const scopedSchedule: ScheduleBySection = {};
  for (const [id, entries] of Object.entries(schedule)) {
    if (inScopeIds.has(id)) scopedSchedule[id] = entries;
  }
  return {
    rows: buildQuizStatusRows(sections, current, scopedSchedule, nowPacific),
    schedule: scopedSchedule,
    now_pacific: nowPacific,
  };
}
