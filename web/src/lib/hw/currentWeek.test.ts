import { describe, it, expect } from "vitest";
import {
  inferYear,
  parseDateText,
  weekStart,
  isCurrentWeek,
  upcomingSession,
} from "./currentWeek";

// The /calendar current-week matcher (plan §3): date_text is a year-less
// display string; months >= 8 belong to the fall year (2026), months < 8 to
// the spring year (2027). Weeks run Mon–Sun. Term starts Mon 2026-08-24.

describe("inferYear", () => {
  it("Aug–Dec → the fall year, Jan–Jul → the next year", () => {
    expect(inferYear(8)).toBe(2026);
    expect(inferYear(12)).toBe(2026);
    expect(inferYear(1)).toBe(2027);
    expect(inferYear(7)).toBe(2027);
  });
});

describe("parseDateText", () => {
  it('parses "Mon 8/24" with the fall year', () => {
    const d = parseDateText("Mon 8/24")!;
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(7); // August
    expect(d.getDate()).toBe(24);
  });

  it("rolls a January date into the SPRING year", () => {
    const d = parseDateText("Mon 1/11")!;
    expect(d.getFullYear()).toBe(2027);
  });

  it('returns null for range/placeholder strings ("Dec 9–16", "—", "")', () => {
    expect(parseDateText("Dec 9–16")).toBeNull();
    expect(parseDateText("—")).toBeNull();
    expect(parseDateText("")).toBeNull();
  });

  it("rejects out-of-range month/day", () => {
    expect(parseDateText("13/40")).toBeNull();
  });
});

describe("weekStart", () => {
  it("maps every day of a week to its MONDAY", () => {
    const mon = new Date(2026, 7, 24); // Mon Aug 24 2026
    expect(weekStart(new Date(2026, 7, 24)).getTime()).toBe(mon.getTime());
    expect(weekStart(new Date(2026, 7, 26)).getTime()).toBe(mon.getTime()); // Wed
    expect(weekStart(new Date(2026, 7, 30)).getTime()).toBe(mon.getTime()); // Sun
    // Next Monday starts a NEW week.
    expect(weekStart(new Date(2026, 7, 31)).getTime()).toBe(
      new Date(2026, 7, 31).getTime()
    );
  });
});

describe("isCurrentWeek", () => {
  it("matches a session inside the same Mon–Sun week as today", () => {
    expect(isCurrentWeek("Mon 8/24", new Date(2026, 7, 26))).toBe(true); // Wed same week
    expect(isCurrentWeek("Wed 8/26", new Date(2026, 7, 24))).toBe(true); // Mon, session later
    expect(isCurrentWeek("Mon 8/24", new Date(2026, 7, 30))).toBe(true); // Sunday boundary
  });

  it("does not match adjacent weeks", () => {
    expect(isCurrentWeek("Mon 8/24", new Date(2026, 7, 31))).toBe(false); // next Mon
    expect(isCurrentWeek("Mon 8/31", new Date(2026, 7, 28))).toBe(false); // prev week
  });

  it("spring dates match against a spring 'today' via year inference", () => {
    // Wed 1/13 (2027). Today = Mon Jan 11 2027.
    expect(isCurrentWeek("Wed 1/13", new Date(2027, 0, 11))).toBe(true);
  });

  it("unparseable rows never highlight", () => {
    expect(isCurrentWeek("Dec 9–16", new Date(2026, 11, 10))).toBe(false);
    expect(isCurrentWeek("—", new Date(2026, 7, 26))).toBe(false);
  });
});

describe("upcomingSession (the /me week/session reminder line)", () => {
  const rows = [
    { session_label: "1", date_text: "Mon 8/24" },
    { session_label: "2", date_text: "Wed 8/26" },
    { session_label: "—", date_text: "Mon 8/31" }, // no-class row: never shown
    { session_label: "3", date_text: "Wed 9/2" },
    { session_label: "Final", date_text: "Dec 9–16" }, // unparseable: never shown
  ];

  it("today IS a session day → that session (current until midnight)", () => {
    expect(upcomingSession(rows, new Date(2026, 7, 24))?.session_label).toBe("1");
  });

  it("between sessions → the NEXT one", () => {
    expect(upcomingSession(rows, new Date(2026, 7, 25))?.session_label).toBe("2");
  });

  it("skips '—' (no class) rows even when their date is next", () => {
    // Thu 8/27: the next dated rows are — (8/31) then session 3 (9/2).
    expect(upcomingSession(rows, new Date(2026, 7, 27))?.session_label).toBe("3");
  });

  it("unparseable dates never match; past-everything → null", () => {
    expect(upcomingSession(rows, new Date(2026, 11, 10))).toBeNull();
  });

  it("empty calendar → null", () => {
    expect(upcomingSession([], new Date(2026, 7, 24))).toBeNull();
  });
});
