// The ONE place the running term is configured (pure constants — safe in
// client components). Next term, bump these AND the term-keyed data they
// anchor: data/quiz_schedule.csv (+ seed_core.py), data/calendar.csv
// (+ import_core.py), and the code fallback SCHEDULE in lib/quiz/schedule.ts —
// docs/OPERATIONS.md §18 (Next term / new instructor) has the checklist. term.test.ts fails loudly if this
// file moves to a new year while the fallback SCHEDULE still holds old dates.

/** The fall semester's calendar year; spring-side months roll into +1
 *  (year inference for year-less calendar strings lives in hw/currentWeek.ts). */
export const TERM_FALL_YEAR = 2026;

/** First day of the term (a Monday), ISO date. */
export const TERM_START_ISO = "2026-08-24";

/** Last day of the term (end of Fall-2026 finals), ISO date. Approximate is
 *  fine — this drives ONLY the /me "download your work" final-week nudge and the
 *  copy that all app data is deleted after the term (plan §2.4); it gates no
 *  data operation. Bump it with the rest of the term config next year. */
export const TERM_END_ISO = "2026-12-16";

/** How many days before TERM_END_ISO the /me download nudge starts showing. */
export const FINAL_DOWNLOAD_NUDGE_DAYS = 14;

/** Last day (inclusive, Pacific) the signed-out landing at `/` is `/setup`:
 *  week 1 only — from the start of week 2 it flips to `/hw` (Peng,
 *  2026-07-27; recreates the old enrollment-phase landing without an
 *  enrollment_open column). Distinct from the repos-public window (weeks
 *  1–2) and the GitHub public→private flip (~week 3, plan §2.3). */
export const SETUP_LANDING_UNTIL_ISO = "2026-08-30";

/**
 * True while the signed-out landing should be /setup (through the end of the
 * public-access window). Pure — caller passes `now` for testability.
 */
export function isSetupLandingWindow(now: Date = new Date()): boolean {
  const end = new Date(`${SETUP_LANDING_UNTIL_ISO}T23:59:59-08:00`).getTime();
  return now.getTime() <= end;
}

/**
 * True inside the final stretch of the term: within FINAL_DOWNLOAD_NUDGE_DAYS
 * of TERM_END_ISO (inclusive) and not yet past it. Drives the one-line /me
 * "download your quiz work before it's deleted" nudge (plan §2.4). Pure — the
 * caller passes `now` so it is trivially testable with a mocked date.
 */
export function isTermEndingSoon(now: Date = new Date()): boolean {
  // End-of-day Pacific on the last term day (UTC-8; the hour is immaterial at
  // day granularity — the nudge is a soft reminder, not a hard cutoff).
  const end = new Date(`${TERM_END_ISO}T23:59:59-08:00`).getTime();
  const days = (end - now.getTime()) / 86_400_000;
  return days >= 0 && days <= FINAL_DOWNLOAD_NUDGE_DAYS;
}
