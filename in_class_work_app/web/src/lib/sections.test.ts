import { describe, it, expect } from "vitest";
import { sectionDisplayLabel, isInScope, sectionsInScope, type SectionInfo } from "./sections";

const S = (over: Partial<SectionInfo>): SectionInfo => ({
  id: "x",
  label: "Section",
  instructor_id: null,
  instructor_name: null,
  meeting_days: null,
  meeting_time: null,
  ...over,
});

describe("sectionDisplayLabel (shared formatter, §2.2/§2.4)", () => {
  it("renders Mon/Wed + morning time", () => {
    expect(sectionDisplayLabel(S({ meeting_days: "mon_wed", meeting_time: "11:00" }))).toBe("Mon/Wed 11:00 am");
  });
  it("renders Tue/Thu + morning time", () => {
    expect(sectionDisplayLabel(S({ meeting_days: "tue_thu", meeting_time: "09:30" }))).toBe("Tue/Thu 9:30 am");
  });
  it("renders an afternoon (pm) time", () => {
    expect(sectionDisplayLabel(S({ meeting_days: "mon_wed", meeting_time: "14:00" }))).toBe("Mon/Wed 2:00 pm");
  });
  it("renders 12:30 pm correctly (noon boundary)", () => {
    expect(sectionDisplayLabel(S({ meeting_days: "mon_wed", meeting_time: "12:30" }))).toBe("Mon/Wed 12:30 pm");
  });
  it("falls back to the label when day/time are unset (e.g. debug)", () => {
    expect(sectionDisplayLabel(S({ label: "Debug", meeting_days: null, meeting_time: null }))).toBe("Debug");
  });
});

describe("isInScope / sectionsInScope (per-instructor scope, §3.2/D2)", () => {
  const psA = S({ id: "mon_wed", instructor_id: "ps" });
  const yaA = S({ id: "ya_a", instructor_id: "ya" });
  const shared = S({ id: "debug", instructor_id: null });

  it("super-admin ('all') sees every section", () => {
    expect(isInScope("all", psA)).toBe(true);
    expect(isInScope("all", yaA)).toBe(true);
    expect(isInScope("all", shared)).toBe(true);
  });

  it("a scoped instructor sees only their own sections + the shared bucket", () => {
    expect(isInScope("ya", yaA)).toBe(true);
    expect(isInScope("ya", shared)).toBe(true); // instructor_id IS NULL => shared
    expect(isInScope("ya", psA)).toBe(false); // the other instructor's section
  });

  it("filters a list by scope", () => {
    const all = [psA, yaA, shared];
    expect(sectionsInScope("all", all).map((s) => s.id)).toEqual(["mon_wed", "ya_a", "debug"]);
    expect(sectionsInScope("ya", all).map((s) => s.id)).toEqual(["ya_a", "debug"]);
    expect(sectionsInScope("ps", all).map((s) => s.id)).toEqual(["mon_wed", "debug"]);
  });
});
