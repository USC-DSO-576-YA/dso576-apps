import { describe, it, expect } from "vitest";
import {
  CHIP_DEFS,
  atRiskSignals,
  isAtRisk,
  checkinRank,
  checkinDot,
  fmtAge,
  fmtRate,
  errorText,
} from "./helpers";
import type { RosterRow } from "./types";

// Pure roster-display logic, testable now that it lives outside the component.

function row(overrides: Partial<RosterRow> = {}): RosterRow {
  return {
    id: "s1",
    name: "Ada",
    email: null,
    section_id: "morning",
    section_label: "Morning",
    instructor_name: null,
    github_username: "ada",
    on_roster: true,
    created_at: null,
    has_code: true,
    repo_status: "invited",
    repo_url: null,
    repo_error: null,
    checkin: null,
    in_class: { submitted: 3, held: 4, rate: 0.75 },
    quiz: { quiz_number: 2, committed: 3, required: 6 },
    ...overrides,
  };
}

describe("CHIP_DEFS low_participation", () => {
  const chip = CHIP_DEFS.find((c) => c.id === "low_participation")!;

  it("flags below half the in-class sessions", () => {
    expect(chip.test(row({ in_class: { submitted: 1, held: 4, rate: 0.25 } }))).toBe(true);
    expect(chip.test(row())).toBe(false); // 75% + quiz progress
  });

  it("flags nothing committed on an active quiz, even with no sessions yet", () => {
    expect(
      chip.test(
        row({
          in_class: { submitted: 0, held: 0, rate: null },
          quiz: { quiz_number: 2, committed: 0, required: 6 },
        })
      )
    ).toBe(true);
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

describe("atRiskSignals / isAtRisk (the union predicate behind the At-risk filter)", () => {
  it("a healthy row (repo invited, GitHub, code, participating, no bad check-in) is NOT at risk", () => {
    expect(atRiskSignals(row())).toEqual([]);
    expect(isAtRisk(row())).toBe(false);
  });

  it("ANY single concerning signal flags the student (union, not intersection)", () => {
    expect(atRiskSignals(row({ repo_status: null }))).toEqual(["Missing repo"]);
    expect(atRiskSignals(row({ github_username: null }))).toEqual(["Missing GitHub"]);
    expect(atRiskSignals(row({ has_code: false }))).toEqual(["No code"]);
    expect(
      atRiskSignals(row({ in_class: { submitted: 1, held: 4, rate: 0.25 } }))
    ).toEqual(["Low participation"]);
    expect(
      atRiskSignals(
        row({ checkin: { status: "struggling", message: null, created_at: "" } })
      )
    ).toEqual(["Struggling"]);
  });

  it("stacks multiple signals (feeds the most-signals-first sort)", () => {
    const r = row({
      github_username: null,
      has_code: false,
      checkin: { status: "struggling", message: null, created_at: "" },
    });
    expect(atRiskSignals(r)).toEqual(["Missing GitHub", "No code", "Struggling"]);
    expect(isAtRisk(r)).toBe(true);
  });

  it("off-roster alone is NOT at risk (administrative, not falling behind)", () => {
    expect(isAtRisk(row({ on_roster: false }))).toBe(false);
    // …and it never inflates the signal count of an otherwise-flagged row.
    expect(atRiskSignals(row({ on_roster: false, has_code: false }))).toEqual(["No code"]);
  });

  it("a getting_by or going_well check-in is not a signal", () => {
    expect(
      isAtRisk(row({ checkin: { status: "getting_by", message: null, created_at: "" } }))
    ).toBe(false);
  });
});

describe("checkinRank / checkinDot", () => {
  it("sorts struggling < getting_by < going_well < none", () => {
    const rank = (status?: string) =>
      checkinRank(row(status ? { checkin: { status, message: null, created_at: "" } } : {}));
    expect(rank("struggling")).toBeLessThan(rank("getting_by"));
    expect(rank("getting_by")).toBeLessThan(rank("going_well"));
    expect(rank("going_well")).toBeLessThan(rank(undefined));
  });

  it("gives the no-check-in dot a distinct glyph and label", () => {
    expect(checkinDot("struggling").cls).toBe("dot-struggling");
    expect(checkinDot(undefined)).toEqual({ glyph: "○", cls: "dot-none", label: "no check-in yet" });
  });
});

describe("fmtAge / fmtRate", () => {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

  it("formats minutes, hours (up to 47h), then days", () => {
    expect(fmtAge(ago(5 * 60_000))).toBe("5m");
    expect(fmtAge(ago(3 * 3_600_000))).toBe("3h");
    expect(fmtAge(ago(47 * 3_600_000))).toBe("47h");
    expect(fmtAge(ago(72 * 3_600_000))).toBe("3d");
  });

  it("never shows a negative age on clock skew", () => {
    expect(fmtAge(new Date(Date.now() + 30_000).toISOString())).toBe("0m");
  });

  it("renders a dash until the section has held a session", () => {
    expect(fmtRate(row({ in_class: { submitted: 0, held: 0, rate: null } }))).toBe("—");
    expect(fmtRate(row())).toBe("75%");
  });
});

describe("errorText", () => {
  it("maps known API codes to friendly text and falls back to the raw code", () => {
    expect(errorText("bad_github")).toMatch(/GitHub username/i);
    expect(errorText("forbidden")).toBe("Not in your scope.");
    expect(errorText("something_else")).toBe("something_else");
  });
});
