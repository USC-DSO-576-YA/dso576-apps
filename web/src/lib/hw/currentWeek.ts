import { TERM_FALL_YEAR } from "../core/term";

// Current-week matcher for the /calendar highlight (plan §3). PURE date logic —
// its only import is the core/term constants, so it stays safe for client
// components (calendar.ts owns the DB read).
//
// calendar_sessions.date_text is a year-less display string ("Mon 8/24",
// "Wed 12/2", "Dec 9–16"). Year inference: months >= 8 (Aug–Dec) belong to
// TERM_FALL_YEAR (core/term.ts), months < 8 (Jan–…) to the next year.
// Unparseable strings (the finals range "Dec 9–16" has no M/D slash form)
// simply never highlight.

export { TERM_FALL_YEAR };

/** Year a bare month belongs to: Aug (8) and later → fall year, else next. */
export function inferYear(month: number, fallYear: number = TERM_FALL_YEAR): number {
  return month >= 8 ? fallYear : fallYear + 1;
}

/**
 * Parse a calendar date_text like "Mon 8/24" to a local Date (midnight), using
 * the term's year inference. Returns null for anything without an M/D form
 * ("Dec 9–16", "—", "").
 */
export function parseDateText(
  dateText: string,
  fallYear: number = TERM_FALL_YEAR
): Date | null {
  const m = /(\d{1,2})\/(\d{1,2})/.exec(dateText);
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return new Date(inferYear(month, fallYear), month - 1, day);
}

/** Local midnight of the MONDAY starting the week containing `d`. */
export function weekStart(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = out.getDay(); // 0 = Sunday
  const back = dow === 0 ? 6 : dow - 1; // Monday-start weeks
  out.setDate(out.getDate() - back);
  return out;
}

/**
 * Does `dateText` fall in the SAME Mon–Sun week as `today`? This is the
 * /calendar current-week highlight: every session row of the current week
 * lights up. Unparseable rows never match.
 */
export function isCurrentWeek(
  dateText: string,
  today: Date,
  fallYear: number = TERM_FALL_YEAR
): boolean {
  const d = parseDateText(dateText, fallYear);
  if (!d) return false;
  return weekStart(d).getTime() === weekStart(today).getTime();
}

/** The two calendar fields the /me reminder line needs (GET /api/calendar rows). */
export interface SessionRef {
  session_label: string; // "1" … "26", "—" (no class), "Final"
  date_text: string; // "Mon 8/24" (display string; year-less in source)
}

/**
 * The current-or-next class session for the /me reminder line: the FIRST row
 * (rows arrive in calendar sort order) whose date is today or later and whose
 * session_label names a real session (not "—"/blank). Today's session counts
 * as "current" until midnight. Rows without a parseable M/D date ("Dec 9–16",
 * "—") never match; null once every dated session is in the past.
 */
export function upcomingSession<T extends SessionRef>(
  rows: T[],
  today: Date,
  fallYear: number = TERM_FALL_YEAR
): T | null {
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  for (const row of rows) {
    const label = row.session_label.trim();
    if (!label || label === "—") continue;
    const d = parseDateText(row.date_text, fallYear);
    if (d && d.getTime() >= midnight.getTime()) return row;
  }
  return null;
}
