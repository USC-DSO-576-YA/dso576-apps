import { describe, it, expect } from "vitest";
import {
  countHeldBySection,
  groupSubmissionsByStudent,
  inClassRate,
} from "./participation";

// In-class participation column math (plan §6, DECIDED: plain column, no
// composite score): submissions ÷ sessions held for the section, whole term,
// with the zero-sessions guard.

describe("countHeldBySection", () => {
  it("counts every session per section (whole term)", () => {
    const held = countHeldBySection([
      { section_id: "mon_wed" },
      { section_id: "mon_wed" },
      { section_id: "tue_thu" },
    ]);
    expect(held.get("mon_wed")).toBe(2);
    expect(held.get("tue_thu")).toBe(1);
    expect(held.get("debug")).toBeUndefined();
  });
});

describe("groupSubmissionsByStudent", () => {
  it("groups per student per session-section; dangling sessions dropped", () => {
    const grouped = groupSubmissionsByStudent([
      { student_id: "a", section_id: "mon_wed" },
      { student_id: "a", section_id: "mon_wed" },
      { student_id: "a", section_id: "tue_thu" }, // moved sections mid-term
      { student_id: "b", section_id: null }, // dangling — ignored
    ]);
    expect(grouped.get("a")?.get("mon_wed")).toBe(2);
    expect(grouped.get("a")?.get("tue_thu")).toBe(1);
    expect(grouped.get("b")).toBeUndefined();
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
