// The ONE place the running term is configured (pure constants — safe in
// client components). Next term, bump these AND the term-keyed data they
// anchor: data/quiz_schedule.csv (+ seed_core.py), data/calendar.csv
// (+ import_core.py), and the code fallback SCHEDULE in lib/quiz/schedule.ts —
// docs/OPERATIONS.md §14 has the checklist. term.test.ts fails loudly if this
// file moves to a new year while the fallback SCHEDULE still holds old dates.

/** The fall semester's calendar year; spring-side months roll into +1
 *  (year inference for year-less calendar strings lives in hw/currentWeek.ts). */
export const TERM_FALL_YEAR = 2026;

/** First day of the term (a Monday), ISO date. */
export const TERM_START_ISO = "2026-08-24";
