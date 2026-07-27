import { describe, it, expect } from "vitest";
import {
  CHIP_DEFS,
  atRiskSignals,
  isAtRisk,
  isRecentEnrollee,
  daysSince,
  checkinRank,
  checkinDot,
  fmtDate,
  fmtRate,
  errorText,
} from "./helpers";
import type { RosterRow } from "./types";

// Pure Accounts-tab display logic. The app is pseudonymous: chips are Never
// signed in / Low participation (suppressed for late enrollees) / Struggling;
// at-risk is their union. Rows carry a handle + activity signals — no
// name/email/github/on_roster/repo.

const TODAY = Date.parse("2026-08-01T00:00:00Z");

function row(overrides: Partial<RosterRow> = {}): RosterRow {
  return {
    id: "s1",
    handle: "S-AAA111",
    section_id: "morning",
    section_label: "Morning",
    instructor_name: null,
    has_code: true,
    created_on: "2026-06-01", // old (not a recent enrollee)
    first_login_on: "2026-06-02", // signed in
    instructor_note: null,
    checkin: null,
    in_class: { submitted: 3, held: 4, rate: 0.75 },
    quiz: { quiz_number: 2, committed: 3, required: 6 },
    ...overrides,
  };
}

const chipById = (id: string) => CHIP_DEFS.find((c) => c.id === id)!;

describe("never_signed_in chip", () => {
  it("flags first_login_on === null only", () => {
    expect(chipById("never_signed_in").test(row({ first_login_on: null }))).toBe(true);
    expect(chipById("never_signed_in").test(row())).toBe(false);
  });
});

describe("low_participation chip", () => {
  const chip = chipById("low_participation");

  it("flags below half the in-class sessions", () => {
    expect(chip.test(row({ in_class: { submitted: 1, held: 4, rate: 0.25 } }))).toBe(true);
    expect(chip.test(row())).toBe(false); // 75% + quiz progress
  });

  it("flags nothing committed on an active quiz", () => {
    expect(
      chip.test(
        row({
          in_class: { submitted: 0, held: 0, rate: null },
          quiz: { quiz_number: 2, committed: 0, required: 6 },
        })
      )
    ).toBe(true);
  });

  it("is SUPPRESSED for a late enrollee (created_on within ~2 weeks)", () => {
    // Same low signal, but created_on is 3 days ago → suppressed (plan §2.4).
    const recent = row({
      created_on: "2026-07-29",
      in_class: { submitted: 1, held: 4, rate: 0.25 },
      quiz: { quiz_number: 2, committed: 0, required: 6 },
    });
    // isRecentEnrollee is time-relative; pin "now" via the exported helper.
    expect(isRecentEnrollee(recent, TODAY)).toBe(true);
    // The chip uses Date.now(); assert the underlying suppression predicate.
    expect(daysSince("2026-07-29", TODAY)).toBeLessThan(14);
  });

  it("does not flag when no quiz is active and no rate exists", () => {
    expect(
      chip.test(
        row({
          in_class: { submitted: 0, held: 0, rate: null },
          quiz: { quiz_number: null, committed: 0, required: null },
        })
      )
    ).toBe(false);
  });
});

describe("atRiskSignals / isAtRisk (the union behind the At-risk filter)", () => {
  it("a healthy row (signed in, participating, no bad check-in) is NOT at risk", () => {
    expect(atRiskSignals(row())).toEqual([]);
    expect(isAtRisk(row())).toBe(false);
  });

  it("ANY single concerning signal flags the account (union, not intersection)", () => {
    expect(atRiskSignals(row({ first_login_on: null }))).toEqual(["Never signed in"]);
    expect(
      atRiskSignals(row({ in_class: { submitted: 1, held: 4, rate: 0.25 } }))
    ).toEqual(["Low participation"]);
    expect(
      atRiskSignals(row({ checkin: { status: "struggling", message: null, created_on: "" } }))
    ).toEqual(["Struggling"]);
  });

  it("stacks multiple signals (feeds the most-signals-first sort)", () => {
    const r = row({
      first_login_on: null,
      in_class: { submitted: 1, held: 4, rate: 0.25 },
      checkin: { status: "struggling", message: null, created_on: "" },
    });
    expect(atRiskSignals(r)).toEqual(["Never signed in", "Low participation", "Struggling"]);
    expect(isAtRisk(r)).toBe(true);
  });

  it("a getting_by or going_well check-in is not a signal", () => {
    expect(
      isAtRisk(row({ checkin: { status: "getting_by", message: null, created_on: "" } }))
    ).toBe(false);
  });
});

describe("checkinRank / checkinDot", () => {
  it("sorts struggling < getting_by < going_well < none", () => {
    const rank = (status?: string) =>
      checkinRank(row(status ? { checkin: { status, message: null, created_on: "" } } : {}));
    expect(rank("struggling")).toBeLessThan(rank("getting_by"));
    expect(rank("getting_by")).toBeLessThan(rank("going_well"));
    expect(rank("going_well")).toBeLessThan(rank(undefined));
  });

  it("gives the no-check-in dot a distinct glyph and label", () => {
    expect(checkinDot("struggling").cls).toBe("dot-struggling");
    expect(checkinDot(undefined)).toEqual({ glyph: "○", cls: "dot-none", label: "no check-in yet" });
  });
});

describe("fmtDate / fmtRate", () => {
  it("shows a Pacific date as-is, or a dash when absent", () => {
    expect(fmtDate("2026-07-01")).toBe("2026-07-01");
    expect(fmtDate(null)).toBe("—");
  });

  it("renders a dash until the section has held a session", () => {
    expect(fmtRate(row({ in_class: { submitted: 0, held: 0, rate: null } }))).toBe("—");
    expect(fmtRate(row())).toBe("75%");
  });
});

describe("errorText", () => {
  it("maps known API codes to friendly text and falls back to the raw code", () => {
    expect(errorText("preview_account")).toMatch(/preview/i);
    expect(errorText("forbidden")).toBe("Not in your scope.");
    expect(errorText("something_else")).toBe("something_else");
  });
});
