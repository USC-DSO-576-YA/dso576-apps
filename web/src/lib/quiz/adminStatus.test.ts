import { describe, it, expect } from "vitest";
import { buildQuizStatusRows } from "./adminStatus";
import type { CurrentModuleInfo } from "./advance";
import type { ScheduleBySection } from "./schedule-db";

// Pure schedule-divergence computation for the admin Quizzes tab: Current vs
// Schedule-says per section, ⚠ (diverges) only when a schedule exists AND
// disagrees with the section's current quiz.

const SECTIONS = [
  {
    id: "mon_wed",
    label: "Mon/Wed 12:30",
    instructor_id: "ps",
    instructor_name: "Peng Shi",
    meeting_days: "mon_wed",
    meeting_time: "12:30",
  },
  {
    id: "tue_thu",
    label: "Tue/Thu 9:30",
    instructor_id: "ps",
    instructor_name: "Peng Shi",
    meeting_days: "tue_thu",
    meeting_time: "09:30",
  },
  {
    id: "debug",
    label: "Debug",
    instructor_id: null,
    instructor_name: null,
    meeting_days: null,
    meeting_time: null,
  },
];

/** Build the per-section current-module map these cases feed in.
 *  Modules are owned + prefixed since 202620; unless a case says otherwise the
 *  section is serving the DEFAULT owner's bank ('ps'). */
function cur(
  entries: [string, number][],
  owner: string | null = "ps"
): Map<string, CurrentModuleInfo | null> {
  return new Map(
    entries.map(([id, n]) => [
      id,
      {
        quiz_number: n,
        slug: `${owner ?? "ps"}-quiz-${String(n).padStart(2, "0")}`,
        instructor_id: owner,
      },
    ])
  );
}

function schedule(): ScheduleBySection {
  return {
    // NOTE the resolver returns the set AFTER the last quiz taken, clamped to
    // the last scheduled quiz — so these fixtures carry one quiz beyond the
    // moment each case probes, or the clamp (not the divergence logic) would
    // be what the assertion measures.
    mon_wed: [
      { quiz_number: 1, advance_at: "2026-08-24T12:30" },
      { quiz_number: 2, advance_at: "2026-08-31T12:30" },
      { quiz_number: 3, advance_at: "2026-09-09T12:30" },
      { quiz_number: 4, advance_at: "2026-09-14T12:30" },
    ],
    tue_thu: [
      { quiz_number: 1, advance_at: "2026-08-25T09:30" },
      { quiz_number: 2, advance_at: "2026-09-01T09:30" },
      { quiz_number: 3, advance_at: "2026-09-08T09:30" },
    ],
    // debug: no entries on purpose (shared section has no schedule)
  };
}

describe("buildQuizStatusRows", () => {
  it("in sync: scheduled matches current → no divergence", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      cur([
        ["mon_wed", 3],
        ["tue_thu", 3],
      ]),
      schedule(),
      // Both tracks have TAKEN quiz 2 by now, so the set they should be
      // practising is 3 — the one quiz 3 will close.
      "2026-09-02T00:00"
    );
    const monWed = rows.find((r) => r.section_id === "mon_wed")!;
    expect(monWed).toMatchObject({ current: 3, scheduled: 3, diverges: false });
    expect(rows.find((r) => r.section_id === "tue_thu")).toMatchObject({
      current: 3,
      scheduled: 3,
      diverges: false,
    });
  });

  it("behind the schedule → diverges (⚠), scheduled = the set after the last quiz taken", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      cur([["mon_wed", 2]]),
      schedule(),
      "2026-09-09T12:30" // quiz 3 has just started (<=), so set 4 is next
    );
    expect(rows.find((r) => r.section_id === "mon_wed")).toMatchObject({
      current: 2,
      scheduled: 4,
      diverges: true,
    });
  });

  it("ahead of the schedule (manual override forward) also diverges", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      cur([["mon_wed", 5]]),
      schedule(),
      "2026-09-02T00:00"
    );
    expect(rows.find((r) => r.section_id === "mon_wed")).toMatchObject({
      current: 5,
      scheduled: 3,
      diverges: true,
    });
  });

  it("before the first advance the schedule floors at quiz 1", () => {
    const rows = buildQuizStatusRows(
      SECTIONS,
      cur([["mon_wed", 1]]),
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
      cur([["debug", 4]]),
      schedule(),
      "2026-09-02T00:00"
    );
    expect(rows.find((r) => r.section_id === "debug")).toMatchObject({
      current: 4,
      scheduled: null,
      diverges: false,
    });
  });

  it("shared/debug (no instructor) with no schedule is NOT flagged unresolvable", () => {
    const rows = buildQuizStatusRows(SECTIONS, new Map(), schedule(), "2026-09-02T00:00");
    expect(rows.find((r) => r.section_id === "debug")).toMatchObject({
      scheduled: null,
      schedule_unresolvable: false,
    });
  });

  it("a REAL section whose schedule can't resolve (e.g. no meeting_time → schedule-db skipped it) is flagged unresolvable", () => {
    const sections = [
      {
        id: "broken",
        label: "Mon/Wed ??",
        instructor_id: "ya",
        instructor_name: "Yeganeh Alimohammadi",
        meeting_days: "mon_wed",
        meeting_time: null, // schedule-db skips it → no entries land in the map
      },
      ...SECTIONS,
    ];
    const rows = buildQuizStatusRows(sections, cur([["broken", 2]]), schedule(), "2026-09-02T00:00");
    expect(rows.find((r) => r.section_id === "broken")).toMatchObject({
      scheduled: null,
      diverges: false, // nothing to diverge from…
      schedule_unresolvable: true, // …but LOUD: it will never auto-advance
    });
    // Sections with a resolvable schedule are never flagged.
    expect(rows.find((r) => r.section_id === "mon_wed")).toMatchObject({
      schedule_unresolvable: false,
    });
  });

  it("a section missing from the current map reads current=null and diverges once scheduled", () => {
    const rows = buildQuizStatusRows(SECTIONS, new Map(), schedule(), "2026-09-02T00:00");
    expect(rows.find((r) => r.section_id === "mon_wed")).toMatchObject({
      current: null,
      scheduled: 3,
      diverges: true,
    });
  });
});
