import { describe, it, expect } from "vitest";
import { buildQuizStatusRows } from "./adminStatus";
import type { ScheduleBySection } from "./schedule-db";

// Pure schedule-divergence computation for the admin Quizzes tab: Current vs
// Schedule-says per section, ⚠ (diverges) only when a schedule exists AND
// disagrees with the section's current quiz.

const SECTIONS = [
  {
    id: "mon_wed",
    label: "Mon/Wed 12:30",
    instructor_name: "Peng Shi",
    meeting_days: "mon_wed",
    meeting_time: "12:30",
  },
  {
    id: "tue_thu",
    label: "Tue/Thu 9:30",
    instructor_name: "Peng Shi",
    meeting_days: "tue_thu",
    meeting_time: "09:30",
  },
  {
    id: "debug",
    label: "Debug",
    instructor_name: null,
    meeting_days: null,
    meeting_time: null,
  },
];

function schedule(): ScheduleBySection {
  return {
    mon_wed: [
      { quiz_number: 1, advance_at: "2026-08-24T12:30" },
      { quiz_number: 2, advance_at: "2026-08-31T12:30" },
      { quiz_number: 3, advance_at: "2026-09-09T12:30" },
    ],
    tue_thu: [
      { quiz_number: 1, advance_at: "2026-08-25T09:30" },
      { quiz_number: 2, advance_at: "2026-09-01T09:30" },
    ],
    // debug: no entries on purpose (shared section has no schedule)
  };
}

describe("buildQuizStatusRows", () => {
  it("in sync: scheduled matches current → no divergence", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      new Map([
        ["mon_wed", 2],
        ["tue_thu", 2],
      ]),
      schedule(),
      "2026-09-02T00:00" // after both quiz-2 advances, before quiz 3
    );
    const monWed = rows.find((r) => r.section_id === "mon_wed")!;
    expect(monWed).toMatchObject({ current: 2, scheduled: 2, diverges: false });
    expect(rows.find((r) => r.section_id === "tue_thu")).toMatchObject({
      current: 2,
      scheduled: 2,
      diverges: false,
    });
  });

  it("behind the schedule → diverges (⚠), scheduled = highest passed advance_at", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      new Map([["mon_wed", 2]]),
      schedule(),
      "2026-09-09T12:30" // quiz-3 advance moment has arrived (<=)
    );
    expect(rows.find((r) => r.section_id === "mon_wed")).toMatchObject({
      current: 2,
      scheduled: 3,
      diverges: true,
    });
  });

  it("ahead of the schedule (manual override forward) also diverges", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      new Map([["mon_wed", 5]]),
      schedule(),
      "2026-09-02T00:00"
    );
    expect(rows.find((r) => r.section_id === "mon_wed")).toMatchObject({
      current: 5,
      scheduled: 2,
      diverges: true,
    });
  });

  it("before the first advance the schedule floors at quiz 1", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      new Map([["mon_wed", 1]]),
      schedule(),
      "2026-08-01T00:00"
    );
    expect(rows.find((r) => r.section_id === "mon_wed")).toMatchObject({
      scheduled: 1,
      diverges: false,
    });
  });

  it("a section with NO schedule entries: scheduled null, never diverges", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      new Map([["debug", 4]]),
      schedule(),
      "2026-09-02T00:00"
    );
    expect(rows.find((r) => r.section_id === "debug")).toMatchObject({
      current: 4,
      scheduled: null,
      diverges: false,
    });
  });

  it("a section missing from the current map reads current=null and diverges once scheduled", () => {
    const rows = buildQuizStatusRows(SECTIONS, new Map(), schedule(), "2026-09-02T00:00");
    expect(rows.find((r) => r.section_id === "mon_wed")).toMatchObject({
      current: null,
      scheduled: 2,
      diverges: true,
    });
  });
});
