// Pure display/filter helpers for the Accounts tab (split out of AccountsTab).

import { MASKED_CODE } from "@/lib/core/identifier";
import type { RosterRow } from "./types";

export const MASK = MASKED_CODE;

/** Days since a Pacific DATE string (YYYY-MM-DD); null date → Infinity (old). */
export function daysSince(dateStr: string | null, now: number = Date.now()): number {
  if (!dateStr) return Infinity;
  const t = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(t)) return Infinity;
  return (now - t) / 86_400_000;
}

/** Late-enrollee window: the Low-participation chip is suppressed inside it. */
export const RECENT_ENROLLEE_DAYS = 14;

export function isRecentEnrollee(r: RosterRow, now: number = Date.now()): boolean {
  return daysSince(r.created_on, now) < RECENT_ENROLLEE_DAYS;
}

export const CHIP_DEFS: { id: string; label: string; test: (r: RosterRow) => boolean }[] = [
  {
    id: "never_signed_in",
    label: "Never signed in",
    test: (r) => r.first_login_on === null,
  },
  {
    id: "low_participation",
    label: "Low participation",
    // Below half the in-class sessions, or nothing committed on an active quiz.
    // SUPPRESSED for late enrollees (younger than ~2 weeks) so a week-3 add
    // doesn't carry false "behind" signals all term (plan §2.4).
    test: (r) =>
      !isRecentEnrollee(r) &&
      ((r.in_class.rate !== null && r.in_class.rate < 0.5) ||
        (r.quiz.quiz_number !== null && r.quiz.committed === 0)),
  },
  { id: "struggling", label: "Struggling", test: (r) => r.checkin?.status === "struggling" },
];

// "At risk" = the UNION of the concerning chips above — any one signal
// qualifies. Deliberately NOT a composite numeric score — the row's chips and
// columns explain WHY a student matched (plan §4.5).
const AT_RISK_CHIP_IDS = new Set(["never_signed_in", "low_participation", "struggling"]);

/** Labels of the concerning signals this account matches (empty = not at risk). */
export function atRiskSignals(r: RosterRow): string[] {
  return CHIP_DEFS.filter((c) => AT_RISK_CHIP_IDS.has(c.id) && c.test(r)).map((c) => c.label);
}

/** ANY concerning signal → at risk (drives the Accounts "At risk" filter). */
export function isAtRisk(r: RosterRow): boolean {
  return atRiskSignals(r).length > 0;
}

export function checkinRank(r: RosterRow): number {
  switch (r.checkin?.status) {
    case "struggling":
      return 0;
    case "getting_by":
      return 1;
    case "going_well":
      return 2;
    default:
      return 3;
  }
}

export function checkinDot(status: string | undefined): { glyph: string; cls: string; label: string } {
  switch (status) {
    case "struggling":
      return { glyph: "●", cls: "dot-struggling", label: "struggling" };
    case "getting_by":
      return { glyph: "●", cls: "dot-getting-by", label: "getting by" };
    case "going_well":
      return { glyph: "●", cls: "dot-going-well", label: "going well" };
    default:
      return { glyph: "○", cls: "dot-none", label: "no check-in yet" };
  }
}

/** A Pacific DATE ("YYYY-MM-DD") shown as-is; "—" when absent. */
export function fmtDate(date: string | null): string {
  return date ?? "—";
}

export function fmtRate(r: RosterRow): string {
  if (r.in_class.rate === null) return "—";
  return `${Math.round(r.in_class.rate * 100)}%`;
}

export function errorText(code: string): string {
  switch (code) {
    case "bad_section":
      return "Pick a section.";
    case "preview_account":
      return "Preview accounts can't be deleted.";
    case "note_too_long":
      return "Note is too long.";
    case "forbidden":
      return "Not in your scope.";
    default:
      return code;
  }
}
