// Pure display/filter helpers for the Roster tab (split out of AccountsTab.tsx).

import type { RosterRow } from "./types";

export const MASK = "••••••••";

export const CHIP_DEFS: { id: string; label: string; test: (r: RosterRow) => boolean }[] = [
  { id: "missing_repo", label: "Missing repo", test: (r) => r.repo_status !== "invited" },
  { id: "missing_github", label: "Missing GitHub", test: (r) => !r.github_username },
  { id: "off_roster", label: "Off-roster", test: (r) => !r.on_roster },
  { id: "no_code", label: "No code", test: (r) => !r.has_code },
  {
    id: "low_participation",
    label: "Low participation",
    // Below half the in-class sessions, or nothing committed on an active quiz.
    test: (r) =>
      (r.in_class.rate !== null && r.in_class.rate < 0.5) ||
      (r.quiz.quiz_number !== null && r.quiz.committed === 0),
  },
  { id: "struggling", label: "Struggling", test: (r) => r.checkin?.status === "struggling" },
];

// "At risk" = the UNION of the concerning chips above — any one signal
// qualifies. off_roster is excluded on purpose: it's administrative
// bookkeeping (absent from the imported roster), not a falling-behind signal.
// Deliberately NOT a composite numeric score — the row's existing chips and
// columns explain WHY a student matched.
const AT_RISK_CHIP_IDS = new Set([
  "missing_repo",
  "missing_github",
  "no_code",
  "low_participation",
  "struggling",
]);

/** Labels of the concerning signals this student matches (empty = not at risk). */
export function atRiskSignals(r: RosterRow): string[] {
  return CHIP_DEFS.filter((c) => AT_RISK_CHIP_IDS.has(c.id) && c.test(r)).map((c) => c.label);
}

/** ANY concerning signal → at risk (drives the Roster "At risk" filter). */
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

export function fmtAge(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${Math.max(mins, 0)}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function fmtRate(r: RosterRow): string {
  if (r.in_class.rate === null) return "—";
  return `${Math.round(r.in_class.rate * 100)}%`;
}

export function errorText(code: string): string {
  switch (code) {
    case "bad_github":
      return "Enter just the GitHub username, e.g. octocat (letters/digits/single hyphens) — not an email or URL.";
    case "github_taken":
      return "That GitHub account is already linked to another student.";
    case "email_exists":
      return "That email already belongs to another student.";
    case "bad_email":
      return "That email doesn't look right.";
    case "bad_name":
      return "Name must be 2–80 characters.";
    case "forbidden":
      return "Not in your scope.";
    default:
      return code;
  }
}
