import { describe, it, expect } from "vitest";
import {
  countHeldForAccount,
  groupSubmissionsByAccount,
  inClassRate,
  type SessionMeta,
} from "./participation";

// In-class participation column math (plan §6, DECIDED: plain column, no
// composite score): submissions ÷ sessions held for the account's section,
// whole term, with the zero-sessions guard. Two de-identification refinements:
//   - WARM-UP sessions/submissions (is_warmup) count on NEITHER side.
//   - LATE-ENROLLEE FAIRNESS: only sessions held on/after created_on count in
//     the held denominator.

function sess(over: Partial<SessionMeta> = {}): SessionMeta {
  return { section_id: "mon_wed", opened_on: "2026-09-01", is_warmup: false, ...over };
}

describe("countHeldForAccount", () => {
  it("counts non-warmup sessions in the account's section (whole term)", () => {
    const sessions = [
      sess({ section_id: "mon_wed" }),
      sess({ section_id: "mon_wed" }),
      sess({ section_id: "tue_thu" }),
    ];
    expect(countHeldForAccount(sessions, "mon_wed", null)).toBe(2);
    expect(countHeldForAccount(sessions, "tue_thu", null)).toBe(1);
    expect(countHeldForAccount(sessions, "debug", null)).toBe(0);
  });

  it("a null section counts nothing", () => {
    expect(countHeldForAccount([sess()], null, null)).toBe(0);
  });
});

describe("groupSubmissionsByAccount", () => {
  it("groups per student per session-section; dangling sessions dropped", () => {
    const grouped = groupSubmissionsByAccount([
      { account_id: "a", section_id: "mon_wed", is_warmup: false },
      { account_id: "a", section_id: "mon_wed", is_warmup: false },
      { account_id: "a", section_id: "tue_thu", is_warmup: false }, // moved sections mid-term
      { account_id: "b", section_id: null, is_warmup: false }, // dangling — ignored
    ]);
    expect(grouped.get("a")?.get("mon_wed")).toBe(2);
    expect(grouped.get("a")?.get("tue_thu")).toBe(1);
    expect(grouped.get("b")).toBeUndefined();
  });
});

describe("warm-up sessions/submissions count on NEITHER side (plan §2.2.3)", () => {
  it("a warm-up session does not add to the held denominator", () => {
    const sessions = [
      sess({ section_id: "mon_wed", is_warmup: false }),
      sess({ section_id: "mon_wed", is_warmup: true }), // warm-up — ignored
    ];
    // Held counts only the ONE non-warmup session, not two.
    expect(countHeldForAccount(sessions, "mon_wed", null)).toBe(1);
  });

  it("a warm-up submission does not add to the numerator", () => {
    const grouped = groupSubmissionsByAccount([
      { account_id: "a", section_id: "mon_wed", is_warmup: false },
      { account_id: "a", section_id: "mon_wed", is_warmup: true }, // warm-up — ignored
    ]);
    // Only the ONE non-warmup submission is grouped, not two.
    expect(grouped.get("a")?.get("mon_wed")).toBe(1);
  });
});

describe("late-enrollee fairness — held counts only sessions on/after created_on", () => {
  it("excludes sessions held before the account's created_on", () => {
    const sessions = [
      sess({ section_id: "mon_wed", opened_on: "2026-08-25" }), // before enroll
      sess({ section_id: "mon_wed", opened_on: "2026-09-01" }), // == created_on: counts
      sess({ section_id: "mon_wed", opened_on: "2026-09-08" }), // after: counts
    ];
    // A week-3 add (created_on 2026-09-01) isn't measured against the earlier run.
    expect(countHeldForAccount(sessions, "mon_wed", "2026-09-01")).toBe(2);
    // With no created_on filter, all three count.
    expect(countHeldForAccount(sessions, "mon_wed", null)).toBe(3);
  });
});

describe("inClassRate — whole-term division with the zero-sessions guard", () => {
  it("divides submissions by sessions held", () => {
    expect(inClassRate(3, 4)).toBeCloseTo(0.75);
    expect(inClassRate(0, 4)).toBe(0);
    expect(inClassRate(4, 4)).toBe(1);
  });

  it("zero (or bogus) sessions held → null, never NaN/Infinity", () => {
    expect(inClassRate(0, 0)).toBeNull();
    expect(inClassRate(5, 0)).toBeNull();
    expect(inClassRate(1, -1)).toBeNull();
    expect(inClassRate(1, Number.NaN)).toBeNull();
  });
});
