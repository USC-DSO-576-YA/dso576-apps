import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SCHEDULE } from "./schedule";
import type { RealSection } from "../core/sections";

// getScheduleRows fallback behavior: the DB (quiz_schedule) is canonical; the
// code SCHEDULE constant is an empty-track fallback only — and using it must
// be LOUD (console.warn), because it means the track was never seeded. The DB
// client is mocked; the live DB is never touched.

let dbRows: unknown[] = [];
vi.mock("../db", () => ({
  getServiceClient: () => ({
    from: () => ({
      select: () => ({
        order: async () => ({ data: dbRows, error: null }),
      }),
    }),
  }),
}));

import { getScheduleRows } from "./schedule-db";

const section = (over: Partial<RealSection>): RealSection => ({
  id: "sec",
  label: "Sec",
  instructor_id: "ps",
  instructor_name: "Peng",
  github_org: null,
  meeting_days: "mon_wed",
  meeting_time: "12:30",
  enrollment_open: false,
  ...over,
});

let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  dbRows = [];
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warnSpy.mockRestore();
});

describe("getScheduleRows (quiz/schedule-db.ts)", () => {
  it("uses DB rows when the track is seeded — composed with the section's time, no warning", async () => {
    dbRows = [
      { instructor_id: "ps", meeting_days: "mon_wed", quiz_number: 1, quiz_date: "2026-08-31" },
      { instructor_id: "ps", meeting_days: "mon_wed", quiz_number: 2, quiz_date: "2026-09-09" },
    ];
    const out = await getScheduleRows([section({ id: "ps_mw" })]);
    expect(out.ps_mw).toEqual([
      { quiz_number: 1, advance_at: "2026-08-31T12:30" },
      { quiz_number: 2, advance_at: "2026-09-09T12:30" },
    ]);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("falls back to the code SCHEDULE for an unseeded track — and warns loudly", async () => {
    const out = await getScheduleRows([section({ id: "ps_mw" })]);
    expect(out.ps_mw).toHaveLength(SCHEDULE.mon_wed.length);
    // Dates from the fallback, time from the SECTION (not the baked 12:30 — use
    // a distinct time to prove composition).
    const out2 = await getScheduleRows([section({ id: "ya_mw", instructor_id: "ya", meeting_time: "11:00" })]);
    expect(out2.ya_mw?.[0]).toEqual({
      quiz_number: 1,
      advance_at: `${SCHEDULE.mon_wed[0].at.slice(0, 10)}T11:00`,
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("code SCHEDULE fallback")
    );
  });

  it("skips (with a warning, never indexing undefined) a section with no usable track", async () => {
    const out = await getScheduleRows([
      section({ id: "debug", instructor_id: null, meeting_days: null, meeting_time: null }),
      section({ id: "odd", meeting_days: "fri_only" }),
    ]);
    expect(out).toEqual({});
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("skipping"));
  });
});
