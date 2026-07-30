import { describe, it, expect } from "vitest";
import { buildRosterRows } from "./assemble";
import type { RosterAccount } from "@/lib/core/accounts";
import type { RealSection } from "@/lib/core/sections";
import type { SessionMeta } from "@/lib/class/participation";
import type { SectionQuizInfo } from "@/lib/quiz/participation";
import type { CheckinFeedRow } from "@/lib/me/checkins";

// The Accounts tab's TWO participation columns (plan §4.5, plain sortable
// columns, NO composite score), tested through the pure route-layer merge:
// In-class = non-warmup submissions ÷ non-warmup sessions held for THEIR
// section on/after created_on (late-enrollee fairness; zero-sessions guard) ·
// Quiz = committed items on the section's CURRENT quiz vs required_total
// (the sample-quiz R, computed inside currentModuleBySection).

function account(over: Partial<RosterAccount>): RosterAccount {
  return {
    id: "s1",
    handle: "S-AAA111",
    section_id: "mon_wed",
    has_code: true,
    created_on: null,
    first_login_on: "2026-07-01",
    instructor_note: null,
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
  },
  {
    id: "tue_thu",
    label: "Tue/Thu",
    instructor_id: "ps",
    instructor_name: "Peng",
    github_org: null,
    meeting_days: "tue_thu",
    meeting_time: "14:00",
  },
];

/** N non-warmup sessions in a section on a fixed date. */
function sessionsFor(sectionId: string, n: number, opened_on = "2026-07-01"): SessionMeta[] {
  return Array.from({ length: n }, () => ({ section_id: sectionId, opened_on, is_warmup: false }));
}

const currentModule = new Map<string, SectionQuizInfo | null>([
  ["mon_wed", { module_id: "m3", quiz_number: 3, required_total: 5 }],
  ["tue_thu", null], // no current quiz set
]);

describe("buildRosterRows — the two participation columns", () => {
  it("in-class = own-section submissions ÷ sessions held; quiz = current-module committed", () => {
    const rows = buildRosterRows(
      [account({})],
      sections,
      sessionsFor("mon_wed", 8),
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
      [account({ id: "s2", section_id: "tue_thu" })],
      sections,
      [], // no sessions anywhere yet
      new Map(),
      currentModule,
      new Map(),
      []
    );
    expect(rows[0].in_class).toEqual({ submitted: 0, held: 0, rate: null });
    expect(rows[0].quiz).toEqual({ quiz_number: null, committed: 0, required: null });
  });

  it("a sectionless account gets null rate + empty quiz column", () => {
    const rows = buildRosterRows(
      [account({ id: "s3", section_id: null })],
      sections,
      sessionsFor("mon_wed", 8),
      new Map([["s3", new Map([["mon_wed", 3]])]]),
      currentModule,
      new Map(),
      []
    );
    expect(rows[0].in_class.rate).toBeNull();
    expect(rows[0].quiz.quiz_number).toBeNull();
    expect(rows[0].section_label).toBeNull();
  });

  it("LATE-ENROLLEE FAIRNESS: held counts only sessions on/after created_on", () => {
    const mixed: SessionMeta[] = [
      { section_id: "mon_wed", opened_on: "2026-07-01", is_warmup: false },
      { section_id: "mon_wed", opened_on: "2026-07-05", is_warmup: false },
      { section_id: "mon_wed", opened_on: "2026-07-12", is_warmup: false }, // on/after
      { section_id: "mon_wed", opened_on: "2026-07-15", is_warmup: false }, // on/after
    ];
    const rows = buildRosterRows(
      [account({ created_on: "2026-07-12" })],
      sections,
      mixed,
      new Map([["s1", new Map([["mon_wed", 2]])]]),
      currentModule,
      new Map(),
      []
    );
    // Only the two sessions on/after 2026-07-12 count in the denominator.
    expect(rows[0].in_class).toEqual({ submitted: 2, held: 2, rate: 1 });
  });

  it("WARM-UP sessions are excluded from the held denominator", () => {
    const withWarmup: SessionMeta[] = [
      { section_id: "mon_wed", opened_on: "2026-07-01", is_warmup: true }, // session 1 warm-up
      { section_id: "mon_wed", opened_on: "2026-07-03", is_warmup: false },
      { section_id: "mon_wed", opened_on: "2026-07-05", is_warmup: false },
    ];
    const rows = buildRosterRows(
      [account({})],
      sections,
      withWarmup,
      new Map([["s1", new Map([["mon_wed", 1]])]]),
      currentModule,
      new Map(),
      []
    );
    expect(rows[0].in_class.held).toBe(2); // the warm-up doesn't count
  });

  it("joins each account's LATEST check-in (missing → null)", () => {
    const checkins: CheckinFeedRow[] = [
      {
        account_id: "s1",
        handle: "S-AAA111",
        section_id: "mon_wed",
        status: "struggling",
        message: "help",
        created_on: "2026-07-01",
      },
    ];
    const rows = buildRosterRows(
      [account({}), account({ id: "s2", handle: "S-BBB222" })],
      sections,
      [],
      new Map(),
      currentModule,
      new Map(),
      checkins
    );
    expect(rows[0].checkin).toEqual({
      status: "struggling",
      message: "help",
      created_on: "2026-07-01",
    });
    expect(rows[1].checkin).toBeNull();
  });
});
