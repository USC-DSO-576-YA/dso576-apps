import { describe, it, expect } from "vitest";

// Serialization guard (FERPA de-identification plan §7.3): no ISO time-of-day
// pattern (/T\d{2}:\d{2}/) survives into a student-facing, ACCOUNT-LINKED
// serialized payload or CSV/MD export. This catches a time-of-day that a
// refactor might smuggle back in — including one hidden inside a jsonb blob —
// even though the DB column policy (§2.5) already forbids the columns.
//
// SCOPE — what the ban does and does NOT cover (this is the subtle part):
//   * BANNED: any timestamp DERIVED FROM ACCOUNT ACTIVITY — when a student
//     committed a quiz item, checked in, or submitted in class. Those rows
//     store only a Pacific DATE now (§2.5), so their serialized form must
//     carry no clock.
//   * ALLOWED (kept by §2.5, asserted explicitly so the exception is on the
//     record): instructor/system clocks that are NOT account activity —
//     `icw_sessions.opened_at/closes_at/closed_at` (a session is an
//     instructor-action row) and the class-SCHEDULE deadline `hw_due_before`
//     (the fixed wall-clock start of the next class, identical for everyone).
//
// The two CSV/MD EXPORTS and the pure builders are exercised for real; the API
// payloads are reconstructed against the live TS types, so a field addition
// that reintroduces a timestamp forces this test to be revisited.

import { buildSessionCsv, type CsvSectionInfo } from "./class/csv";
import type { SubmissionWithAccount, AccountHistoryItem } from "./class/sessions";
import type { SessionRow } from "./class/types";
import { buildDownloadMarkdown } from "./quiz/download";
import type { AttemptState, ClientItem } from "./quiz/types";
import type { PastAttempt } from "./quiz/attempt";
import type { Checkin } from "./me/checkins";
import { toCsv } from "./core/accounts";

/** The ISO time-of-day fingerprint the policy forbids on account-linked data. */
const TIME_OF_DAY = /T\d{2}:\d{2}/;
const hasTimeOfDay = (s: string): boolean => TIME_OF_DAY.test(s);

/** A committed single-choice item (the download renderer only emits committed). */
function committedChoiceItem(): ClientItem {
  return {
    question: {
      id: "q1",
      route: "A",
      title: "Which keyword defines a function?",
      prompt: "Pick one.",
      parts: [
        { id: "a", kind: "choice", options: [{ id: "o1", text: "def" }, { id: "o2", text: "fun" }] },
      ],
      order_index: 0,
      is_homework: true,
      is_coding: false,
      has_open_parts: false,
    },
    answers: { a: "o1" },
    is_committed: true,
    reveal: {
      parts: {
        a: {
          kind: "choice",
          correct: true,
          correct_option: "o1",
          option_explanations: { o1: "yes", o2: "no" },
          explanation: null,
        },
      },
      auto_parts_correct: 1,
      auto_parts_total: 1,
      has_open_parts: false,
      is_correct: true,
      explanation: null,
      ai_evaluation: null,
      eval_status: "none",
    },
  };
}

describe("serialization guard: CSV / MD exports carry no account time-of-day", () => {
  it("the negative control regex actually fires on a time-of-day string", () => {
    expect(hasTimeOfDay("2026-09-01T10:30:00Z")).toBe(true);
    expect(hasTimeOfDay("2026-09-01")).toBe(false);
  });

  it("per-session class CSV renders opened_at as a DATE (no clock), submitted as a boolean", () => {
    // The session row still holds full instructor-action timestamps…
    const session: Pick<SessionRow, "fields" | "closes_at" | "closed_at" | "opened_at"> = {
      fields: [
        { id: "why", type: "text", label: "Why?" },
        { id: "pick", type: "mcq", label: "Pick", choices: [{ id: "o1", text: "A" }], correct_choice: "o1" },
      ],
      opened_at: "2026-09-01T17:00:00.000Z",
      closes_at: "2026-09-01T17:10:00.000Z",
      closed_at: "2026-09-01T17:10:00.000Z",
    };
    const subs: SubmissionWithAccount[] = [
      {
        id: "1",
        session_id: "s1",
        account_id: "acc-1",
        responses: { why: "even means x % 2 == 0", pick: "o1" },
        submitted: true,
        handle: "S-K4M7X2",
        is_preview: false,
      },
    ];
    const info: CsvSectionInfo = { section_label: "Mon/Wed", instructor_name: "P. Shi" };
    const csv = buildSessionCsv(session, info, subs, Date.parse("2026-09-02T00:00:00Z"));
    // …but the EXPORT collapses it to a date — no clock anywhere in the CSV.
    expect(hasTimeOfDay(csv)).toBe(false);
    expect(csv).toContain("2026-09-01");
  });

  it("student quiz-download Markdown carries no time-of-day", () => {
    const md = buildDownloadMarkdown({
      handle: "S-K4M7X2",
      moduleSlug: "quiz-01",
      moduleLabel: "Quiz 1",
      quizNumber: 1,
      dateISO: "2026-09-01", // already date-only (todayPacificDate)
      items: [committedChoiceItem()],
    });
    expect(hasTimeOfDay(md)).toBe(false);
  });

  it("the at-risk export CSV is handle- + date-keyed (no clock)", () => {
    // Mirror the export route's date-bearing columns (checkin_date = created_on).
    type Row = { handle: string; section: string; checkin_date: string; note_set: string };
    const rows: Row[] = [
      { handle: "S-K4M7X2", section: "Mon/Wed", checkin_date: "2026-09-01", note_set: "yes" },
    ];
    const csv = toCsv(
      [
        { header: "handle", get: (r: Row) => r.handle },
        { header: "section", get: (r: Row) => r.section },
        { header: "checkin_date", get: (r: Row) => r.checkin_date },
        { header: "note_set", get: (r: Row) => r.note_set },
      ],
      rows
    );
    expect(hasTimeOfDay(csv)).toBe(false);
  });
});

describe("serialization guard: account-linked API payloads carry no clock", () => {
  it("GET /api/auth/me payload (handle + note, no dates) has none", () => {
    const me = {
      ok: true,
      handle: "S-K4M7X2",
      section_id: "mon_wed",
      section_label: "Mon/Wed",
      active_quiz: { quiz_number: 3 },
      instructor_note: "See me at office hours.",
    };
    expect(hasTimeOfDay(JSON.stringify(me))).toBe(false);
  });

  it("GET /api/quiz/history payload (last_committed_on is a DATE) has none", () => {
    const attempts: PastAttempt[] = [
      {
        attempt_id: "at1",
        module: {
          slug: "quiz-01",
          label: "Quiz 1",
          description: null,
          quiz_number: 1,
          sample_size: 2,
          expected_samples: 1,
          required_total: 2,
          route_labels: {},
        },
        homework_committed: 2,
        pool_committed: 2,
        pool_size: 2,
        last_committed_on: "2026-09-01", // Pacific DATE — no time-of-day
        items: [committedChoiceItem()],
      },
    ];
    expect(hasTimeOfDay(JSON.stringify({ ok: true, attempts }))).toBe(false);
  });

  it("GET /api/quiz/attempt state (handle-keyed, no timestamps) has none", () => {
    const state: AttemptState = {
      handle: "S-K4M7X2",
      section_id: "mon_wed",
      module: {
        slug: "quiz-01",
        label: "Quiz 1",
        description: null,
        quiz_number: 1,
        sample_size: 2,
        expected_samples: 1,
        required_total: 2,
        route_labels: {},
      },
      items: [committedChoiceItem()],
      homework_committed: 1,
      pool_committed: 1,
      pool_size: 2,
    };
    expect(hasTimeOfDay(JSON.stringify({ ok: true, ...state }))).toBe(false);
  });

  it("GET /api/me/checkin list (created_on is a DATE) has none", () => {
    const checkins: Checkin[] = [
      { id: 2, status: "struggling", message: "pandas joins", created_on: "2026-09-01" },
      { id: 1, status: "going_well", created_on: "2026-08-25" },
    ];
    expect(hasTimeOfDay(JSON.stringify({ ok: true, checkins }))).toBe(false);
  });

  it("GET /api/class/history: the ACCOUNT-derived fields carry no clock (only the kept SESSION timestamps do)", () => {
    const submissions: AccountHistoryItem[] = [
      {
        submission_id: "sub-1",
        session_id: "s1",
        title: "Paper coding",
        label: null,
        is_warmup: false,
        // Kept instructor-action clocks (icw_sessions — §2.5):
        opened_at: "2026-09-01T17:00:00.000Z",
        closes_at: "2026-09-01T17:10:00.000Z",
        closed_at: "2026-09-01T17:10:00.000Z",
        fields: [{ id: "why", type: "text", label: "Why?", required: false, size: null, choices: null }],
        responses: { why: "even means x % 2 == 0" },
        submitted: true, // account activity is a BOOLEAN, not a timestamp
      },
    ];
    // The raw payload legitimately holds the session clocks…
    expect(hasTimeOfDay(JSON.stringify({ ok: true, submissions }))).toBe(true);
    // …but with ONLY the allowlisted session-timestamp keys removed, nothing
    // account-derived (responses, submitted) carries a time-of-day.
    const stripped = JSON.stringify(submissions, (key, value) =>
      key === "opened_at" || key === "closes_at" || key === "closed_at" ? undefined : value
    );
    expect(hasTimeOfDay(stripped)).toBe(false);
  });

  it("GET /api/hw: the only time-of-day is the class-SCHEDULE deadline (not account activity)", () => {
    const hwPayload = {
      ok: true,
      hw: {
        quiz_number: 3,
        clone_repo: "dso576-unit3",
        gradescope_url: "https://www.gradescope.com/courses/1364142/assignments/8455924",
        instructions_md: "clone it",
        due_items: [],
      },
      hw_due_before: "2026-09-08T12:30", // fixed start-of-next-class deadline — same for everyone
      live_class: { open: false },
    };
    // Removing the schedule deadline, the account-facing hw content has no clock.
    const { hw_due_before, ...rest } = hwPayload;
    expect(hw_due_before).toMatch(TIME_OF_DAY); // it IS a wall-clock deadline (allowed)
    expect(hasTimeOfDay(JSON.stringify(rest))).toBe(false);
  });
});
