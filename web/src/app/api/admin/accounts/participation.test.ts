import { describe, it, expect } from "vitest";
import { buildRosterRows } from "./assemble";
import type { RosterAccount } from "@/lib/core/accounts";
import type { RealSection } from "@/lib/core/sections";
import type { SectionQuizInfo } from "@/lib/quiz/participation";
import type { CheckinFeedRow } from "@/lib/me/checkins";

// The Roster tab's TWO participation columns (plan §6, DECIDED: plain
// sortable columns, NO composite score), tested through the pure route-layer
// merge: In-class = submissions ÷ sessions held for THEIR section (whole
// term, zero-sessions guard) · Quiz = committed items on the section's
// CURRENT quiz vs required.

function student(over: Partial<RosterAccount>): RosterAccount {
  return {
    id: "s1",
    name: "Ada",
    email: "ada@usc.edu",
    section_id: "mon_wed",
    github_username: "ada-l",
    on_roster: true,
    created_at: null,
    has_code: true,
    repo_status: "invited",
    repo_url: "https://github.com/x/y",
    repo_error: null,
    ...over,
  };
}

const sections: RealSection[] = [
  {
    id: "mon_wed",
    label: "Mon/Wed",
    instructor_id: "ps",
    instructor_name: "Peng",
    github_org: null,
    meeting_days: "mon_wed",
    meeting_time: "14:00",
    enrollment_open: true,
  },
  {
    id: "tue_thu",
    label: "Tue/Thu",
    instructor_id: "ps",
    instructor_name: "Peng",
    github_org: null,
    meeting_days: "tue_thu",
    meeting_time: "14:00",
    enrollment_open: false,
  },
];

const currentModule = new Map<string, SectionQuizInfo | null>([
  ["mon_wed", { module_id: "m3", quiz_number: 3, required_count: 5 }],
  ["tue_thu", null], // no current quiz set
]);

describe("buildRosterRows — the two participation columns", () => {
  it("in-class = own-section submissions ÷ sessions held; quiz = current-module committed", () => {
    const rows = buildRosterRows(
      [student({})],
      sections,
      new Map([["mon_wed", 8]]),
      new Map([["s1", new Map([["mon_wed", 6], ["tue_thu", 2]])]]), // old-section subs ignored
      currentModule,
      new Map([["s1", new Map([["m3", 4], ["m2", 9]])]]), // other modules ignored
      []
    );
    expect(rows[0].in_class).toEqual({ submitted: 6, held: 8, rate: 0.75 });
    expect(rows[0].quiz).toEqual({ quiz_number: 3, committed: 4, required: 5 });
    expect(rows[0].section_label).toBe("Mon/Wed");
  });

  it("ZERO sessions held → rate null (never NaN); no activity → zeros", () => {
    const rows = buildRosterRows(
      [student({ id: "s2", section_id: "tue_thu" })],
      sections,
      new Map(), // no sessions anywhere yet
      new Map(),
      currentModule,
      new Map(),
      []
    );
    expect(rows[0].in_class).toEqual({ submitted: 0, held: 0, rate: null });
    // tue_thu has no current quiz → the quiz column is explicitly empty.
    expect(rows[0].quiz).toEqual({ quiz_number: null, committed: 0, required: null });
  });

  it("a sectionless (off-roster) student gets null rate + empty quiz column", () => {
    const rows = buildRosterRows(
      [student({ id: "s3", section_id: null })],
      sections,
      new Map([["mon_wed", 8]]),
      new Map([["s3", new Map([["mon_wed", 3]])]]),
      currentModule,
      new Map(),
      []
    );
    expect(rows[0].in_class.rate).toBeNull();
    expect(rows[0].quiz.quiz_number).toBeNull();
    expect(rows[0].section_label).toBeNull();
  });

  it("joins each student's LATEST check-in (missing → null)", () => {
    const checkins: CheckinFeedRow[] = [
      {
        account_id: "s1",
        name: "Ada",
        email: null,
        section_id: "mon_wed",
        status: "struggling",
        message: "help",
        created_at: "2026-07-01T00:00:00Z",
      },
    ];
    const rows = buildRosterRows(
      [student({}), student({ id: "s2", name: "Alan" })],
      sections,
      new Map(),
      new Map(),
      currentModule,
      new Map(),
      checkins
    );
    expect(rows[0].checkin).toEqual({
      status: "struggling",
      message: "help",
      created_at: "2026-07-01T00:00:00Z",
    });
    expect(rows[1].checkin).toBeNull();
  });
});
