// Check-in nudge conditions (plan §5b + phase-6 scope). Pure functions — the
// client components (/quiz, /hw) call these; the banners they gate are
// non-blocking, dismissible, and persist nowhere beyond the visit.

/** A check-in older than this many days is "stale" (the /hw nudge). */
export const CHECKIN_STALE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * /quiz nudge: fire exactly when the homework set COMPLETES during this visit
 * — the committed count crosses the threshold R = min(S × E, pool), the
 * sample-quiz required_total (SAMPLE_QUIZZES_PLAN.md; callers pass
 * module.required_total). Loading a page whose set was already complete does
 * not nudge (that's not "just completed", and it would nag on every visit).
 */
export function homeworkJustCompleted(
  prevCommitted: number,
  nextCommitted: number,
  requiredCount: number
): boolean {
  if (requiredCount <= 0) return false;
  return prevCommitted < requiredCount && nextCommitted >= requiredCount;
}

/**
 * /hw nudge: the last check-in is more than 7 days old. Never having checked
 * in counts as stale (so week-2+ students who never checked in get the nudge);
 * an unparseable timestamp is treated as stale rather than hiding the nudge.
 */
export function checkinStale(
  lastCheckinAt: string | null,
  now: number = Date.now()
): boolean {
  if (!lastCheckinAt) return true;
  const t = Date.parse(lastCheckinAt);
  if (Number.isNaN(t)) return true;
  return now - t > CHECKIN_STALE_DAYS * DAY_MS;
}
