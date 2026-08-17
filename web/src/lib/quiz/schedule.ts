// Quiz schedule, transcribed from tools/build_syllabi.py SECTIONS.
// Each entry is when QUIZ N IS TAKEN: the class meeting it is scheduled for
// (the "Quiz N" rows), at that section's class START time, America/Los_Angeles.
//
// Quiz N closes module N, so PRACTICE SET N is the one live between Quiz N-1
// and Quiz N (Quiz 0 = first login, no blocker — hence the floor at 1). The
// resolvers therefore serve `last quiz taken + 1`, NOT the quiz whose date has
// just passed — see resolveActiveQuizFromEntries.
//
// Switch points are stored as Pacific WALL-CLOCK strings "YYYY-MM-DDTHH:MM".
// We compare them against the Pacific wall-clock string of "now" (built via a
// cached Intl.DateTimeFormat with timeZone America/Los_Angeles), so the
// comparison is DST-safe by construction — no UTC-offset math, and the Nov 1
// 2026 fall-back never shifts a switch point. Lexicographic compare of these
// fixed-width strings == chronological compare.
//
// A Vitest test (schedule.test.ts) asserts these dates match build_syllabi.py.

export interface QuizSwitch {
  quiz_number: number;
  at: string; // Pacific wall-clock "YYYY-MM-DDTHH:MM"
}

// `MeetingDays` is the small closed union that keys the *schedule* (not sections).
// Which sections exist is now runtime DB data (`loadRealSections()`, lib/sections.ts);
// meaning moved to the `instructor_id` + `meeting_days` + `meeting_time` columns.
// This union only enumerates the calendar patterns a section can map to.
export type MeetingDays = "mon_wed" | "tue_thu";

// Empty-DB FALLBACK only. The canonical schedule now lives in the DB
// (`quiz_schedule`, seeded from data/quiz_schedule.csv). These per-`MeetingDays`
// date+time strings are used only when a section's DB track has no rows: the DATE
// is taken from here and re-composed with the section's own `meeting_time`
// (schedule-db.ts). Mon/Wed here bakes 12:30 as a representative time; Tue/Thu 09:30.
// (Quiz 2 lands on a Wed due to Labor Day; Quiz 13 on Mon 11/30.)
export const SCHEDULE: Record<MeetingDays, QuizSwitch[]> = {
  mon_wed: [
    { quiz_number: 1, at: "2026-08-31T12:30" },
    { quiz_number: 2, at: "2026-09-09T12:30" }, // Wed (Labor Day week)
    { quiz_number: 3, at: "2026-09-14T12:30" },
    { quiz_number: 4, at: "2026-09-21T12:30" },
    { quiz_number: 5, at: "2026-09-28T12:30" },
    { quiz_number: 6, at: "2026-10-05T12:30" },
    { quiz_number: 7, at: "2026-10-12T12:30" },
    { quiz_number: 8, at: "2026-10-19T12:30" },
    { quiz_number: 9, at: "2026-10-26T12:30" },
    { quiz_number: 10, at: "2026-11-02T12:30" }, // after DST ends (Nov 1)
    { quiz_number: 11, at: "2026-11-09T12:30" },
    { quiz_number: 12, at: "2026-11-16T12:30" },
    { quiz_number: 13, at: "2026-11-30T12:30" },
  ],
  // Tue/Thu class starts 9:30 am; quizzes fall on the section's Tuesday meetings.
  tue_thu: [
    { quiz_number: 1, at: "2026-09-01T09:30" },
    { quiz_number: 2, at: "2026-09-08T09:30" },
    { quiz_number: 3, at: "2026-09-15T09:30" },
    { quiz_number: 4, at: "2026-09-22T09:30" },
    { quiz_number: 5, at: "2026-09-29T09:30" },
    { quiz_number: 6, at: "2026-10-06T09:30" },
    { quiz_number: 7, at: "2026-10-13T09:30" },
    { quiz_number: 8, at: "2026-10-20T09:30" },
    { quiz_number: 9, at: "2026-10-27T09:30" },
    { quiz_number: 10, at: "2026-11-03T09:30" }, // after DST ends (Nov 1)
    { quiz_number: 11, at: "2026-11-10T09:30" },
    { quiz_number: 12, at: "2026-11-17T09:30" },
    { quiz_number: 13, at: "2026-12-01T09:30" },
  ],
};

let _fmt: Intl.DateTimeFormat | null = null;
function pacificFormatter(): Intl.DateTimeFormat {
  if (!_fmt) {
    _fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return _fmt;
}

/** Current Pacific wall-clock as "YYYY-MM-DDTHH:MM" (matches the SCHEDULE format). */
export function pacificWallClock(now: Date = new Date()): string {
  const parts = pacificFormatter().formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  // en-CA gives ISO-ish numeric parts; hour "24" can appear at midnight — normalize.
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

/**
 * The PRACTICE SET a section should be on, given a Pacific wall-clock string.
 * Set N is live between Quiz N-1 and Quiz N (Quiz 0 = first login, nothing
 * blocking), so this is `last quiz taken + 1` — floored at 1 and clamped to the
 * last scheduled quiz. See resolveActiveQuizFromEntries for the full rationale.
 */
export function resolveActiveQuiz(
  section: MeetingDays,
  nowPacific: string = pacificWallClock()
): number {
  // `at` is when Quiz N is TAKEN, and Quiz N closes module N — so the set a
  // section needs is the one AFTER the last quiz taken (clamped to the last
  // set). Mirrors resolveActiveQuizFromEntries; see its doc comment for why
  // "highest passed" was wrong.
  let taken = 0;
  for (const s of SCHEDULE[section]) {
    if (s.at <= nowPacific) taken = s.quiz_number;
  }
  const last = SCHEDULE[section][SCHEDULE[section].length - 1]?.quiz_number ?? 1;
  return Math.min(Math.max(taken + 1, 1), Math.max(last, 1));
}
