import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SCHEDULE,
  resolveActiveQuiz,
  pacificWallClock,
  type MeetingDays,
} from "./schedule";
import {
  resolveActiveQuizFromEntries,
  composeAdvanceAt,
} from "./schedule-db";

const here = path.dirname(fileURLToPath(import.meta.url));

describe("pacificWallClock is DST-safe", () => {
  it("summer instant maps to PDT (UTC-7)", () => {
    // 19:30Z on 2026-09-14 == 12:30 PDT
    expect(pacificWallClock(new Date("2026-09-14T19:30:00Z"))).toBe(
      "2026-09-14T12:30"
    );
  });
  it("post-DST instant maps to PST (UTC-8)", () => {
    // DST ends Nov 1 2026; 17:30Z on 2026-11-03 == 09:30 PST
    expect(pacificWallClock(new Date("2026-11-03T17:30:00Z"))).toBe(
      "2026-11-03T09:30"
    );
  });
});

describe("resolveActiveQuiz (code fallback, keyed by MeetingDays)", () => {
  it("floors at Quiz 1 before the season starts", () => {
    expect(resolveActiveQuiz("mon_wed", "2026-08-01T00:00")).toBe(1);
    expect(resolveActiveQuiz("tue_thu", "2026-08-01T00:00")).toBe(1);
  });

  it("serves set N BEFORE quiz N — the whole point of a practice quiz", () => {
    // Quiz 1 is Mon 8/31 12:30; Quiz 2 is Wed 9/9. Through the week that leads
    // up to Quiz 2, the section must be on set 2 so the required practice can
    // actually be completed before it. (Regression: this used to serve set 1
    // until the moment Quiz 2 started — see resolveActiveQuizFromEntries.)
    expect(resolveActiveQuiz("mon_wed", "2026-09-01T09:00")).toBe(2);
    expect(resolveActiveQuiz("mon_wed", "2026-09-09T12:29")).toBe(2);
  });

  it("moves to the next set the moment a quiz starts, not a minute before", () => {
    // Quiz 3 is Mon 9/14 12:30 — at 12:29 the section is still practising 3.
    expect(resolveActiveQuiz("mon_wed", "2026-09-14T12:29")).toBe(3);
    expect(resolveActiveQuiz("mon_wed", "2026-09-14T12:30")).toBe(4);
  });

  it("handles the post-DST quizzes (Quiz 10)", () => {
    expect(resolveActiveQuiz("tue_thu", "2026-11-03T09:29")).toBe(10);
    expect(resolveActiveQuiz("tue_thu", "2026-11-03T09:30")).toBe(11);
  });

  it("settles on Quiz 13 after the last quiz — there is no set 14", () => {
    expect(resolveActiveQuiz("mon_wed", "2026-12-31T23:59")).toBe(13);
    expect(resolveActiveQuiz("tue_thu", "2026-12-31T23:59")).toBe(13);
  });
});

// The DB-backed schedule reuses the same logic over rows; assert it agrees with
// resolveActiveQuiz when fed the code schedule reshaped into DB rows.
describe("resolveActiveQuizFromEntries matches resolveActiveQuiz", () => {
  const asEntries = (section: MeetingDays) =>
    SCHEDULE[section].map((s) => ({ quiz_number: s.quiz_number, advance_at: s.at }));

  it.each([
    ["mon_wed", "2026-08-01T00:00"] as const,
    ["mon_wed", "2026-09-01T09:00"] as const,
    ["mon_wed", "2026-09-14T12:29"] as const,
    ["mon_wed", "2026-09-14T12:30"] as const,
    ["mon_wed", "2026-12-31T23:59"] as const,
    ["tue_thu", "2026-11-03T09:29"] as const,
    ["tue_thu", "2026-11-03T09:30"] as const,
  ])("%s at %s", (section, nowPacific) => {
    expect(resolveActiveQuizFromEntries(asEntries(section), nowPacific)).toBe(
      resolveActiveQuiz(section, nowPacific)
    );
  });

  it("is safe when handed an undefined/empty entry list (skipped section)", () => {
    expect(resolveActiveQuizFromEntries(undefined)).toBe(1);
    expect(resolveActiveQuizFromEntries([])).toBe(1);
  });

  it("clamps to the last scheduled quiz — there is no set beyond the schedule", () => {
    // After the FINAL quiz there is no next module to advance to; the section
    // stays on the last set rather than pointing at a module that isn't seeded.
    const entries = [
      { quiz_number: 1, advance_at: "2026-08-31T12:30" },
      { quiz_number: 2, advance_at: "2026-09-09T12:30" },
    ];
    expect(resolveActiveQuizFromEntries(entries, "2026-09-09T12:29")).toBe(2);
    expect(resolveActiveQuizFromEntries(entries, "2026-09-09T12:30")).toBe(2);
    expect(resolveActiveQuizFromEntries(entries, "2027-01-01T00:00")).toBe(2);
  });
});

// advance_at is DERIVED at read time as `quiz_date @ section.meeting_time`. Two
// sections that share a track (Peng & Yeganeh both Mon/Wed) differ only by time, so
// the SAME date composes to DIFFERENT advance_at — and the compare stays correct
// across the Nov 1 2026 DST fall-back (Pacific wall-clock, lexicographic).
describe("advance_at composition (per-section time; DST fall-back)", () => {
  it("composes quiz_date + meeting_time into a wall-clock string", () => {
    expect(composeAdvanceAt("2026-11-02", "12:30")).toBe("2026-11-02T12:30");
    expect(composeAdvanceAt("2026-11-02", "11:00")).toBe("2026-11-02T11:00");
    // tolerates a full timestamp in the date slot (takes the date part).
    expect(composeAdvanceAt("2026-11-02T00:00", "14:00")).toBe("2026-11-02T14:00");
  });

  // Mon/Wed dates (date-only) from the CSV/SCHEDULE, composed at each section's time.
  const monWedDates = SCHEDULE.mon_wed.map((s) => s.at.slice(0, 10));
  const entriesAt = (meetingTime: string) =>
    monWedDates.map((d, i) => ({
      quiz_number: i + 1,
      advance_at: composeAdvanceAt(d, meetingTime),
    }));

  it("Peng Mon/Wed 12:30 flips Quiz 10 at 12:30 PST on 2026-11-02", () => {
    const e = entriesAt("12:30"); // Quiz 10 date = 2026-11-02 (post-DST)
    // 2026-11-02 is PST (UTC-8): 20:29Z == 12:29 PST, 20:30Z == 12:30 PST.
    expect(resolveActiveQuizFromEntries(e, pacificWallClock(new Date("2026-11-02T20:29:00Z")))).toBe(10);
    expect(resolveActiveQuizFromEntries(e, pacificWallClock(new Date("2026-11-02T20:30:00Z")))).toBe(11);
  });

  it("Yeganeh Mon/Wed 11:00 flips the SAME date's quiz an hour earlier (per-section)", () => {
    const e = entriesAt("11:00"); // same Quiz 10 date, earlier class time
    // 2026-11-02 PST: 18:59Z == 10:59 PST, 19:00Z == 11:00 PST.
    expect(resolveActiveQuizFromEntries(e, pacificWallClock(new Date("2026-11-02T18:59:00Z")))).toBe(10);
    expect(resolveActiveQuizFromEntries(e, pacificWallClock(new Date("2026-11-02T19:00:00Z")))).toBe(11);
    // ...and at Peng's 12:30 flip instant Yeganeh has already moved on.
    expect(resolveActiveQuizFromEntries(e, pacificWallClock(new Date("2026-11-02T20:30:00Z")))).toBe(11);
  });
});

// Self-contained drift guard (plan §2.3/§4, D7): the canonical data file
// data/quiz_schedule.csv must hold all 39 rows the sync (seed_core.py) would seed
// — three full tracks — with valid keys/dates, and Yeganeh's Mon/Wed track seeded
// as a copy of Peng's. NO cross-repo (build_syllabi.py) check — the repo is
// self-contained.
describe("data/quiz_schedule.csv is the well-formed sync source", () => {
  const csv = readFileSync(
    path.join(here, "../../../../data/quiz_schedule.csv"),
    "utf8"
  );
  const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const header = lines[0];
  const rows = lines.slice(1).map((l) => {
    const [instructor_id, meeting_days, quiz_number, quiz_date] = l.split(",").map((c) => c.trim());
    return { instructor_id, meeting_days, quiz_number: Number(quiz_number), quiz_date };
  });

  it("has the expected header", () => {
    expect(header).toBe("instructor_id,meeting_days,quiz_number,quiz_date");
  });

  it("holds exactly 39 rows across three full tracks (13 each)", () => {
    expect(rows.length).toBe(39);
    const tracks = new Map<string, number>();
    for (const r of rows) {
      tracks.set(`${r.instructor_id},${r.meeting_days}`, (tracks.get(`${r.instructor_id},${r.meeting_days}`) ?? 0) + 1);
    }
    expect([...tracks.entries()].sort()).toEqual([
      ["ps,mon_wed", 13],
      ["ps,tue_thu", 13],
      ["ya,mon_wed", 13],
    ]);
  });

  it("has unique (instructor_id, meeting_days, quiz_number) keys and valid dates", () => {
    const keys = new Set<string>();
    for (const r of rows) {
      const key = `${r.instructor_id},${r.meeting_days},${r.quiz_number}`;
      expect(keys.has(key)).toBe(false);
      keys.add(key);
      expect(r.quiz_number).toBeGreaterThanOrEqual(1);
      expect(r.quiz_number).toBeLessThanOrEqual(13);
      expect(r.quiz_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  const datesFor = (instructor: string, days: string) =>
    new Map(
      rows.filter((r) => r.instructor_id === instructor && r.meeting_days === days).map((r) => [r.quiz_number, r.quiz_date])
    );

  it("Peng's tracks match the code SCHEDULE fallback dates", () => {
    const ps_mw = datesFor("ps", "mon_wed");
    for (const s of SCHEDULE.mon_wed) expect(ps_mw.get(s.quiz_number)).toBe(s.at.slice(0, 10));
    const ps_tt = datesFor("ps", "tue_thu");
    for (const s of SCHEDULE.tue_thu) expect(ps_tt.get(s.quiz_number)).toBe(s.at.slice(0, 10));
  });

  it("Yeganeh's Mon/Wed track is seeded as a copy of Peng's Mon/Wed dates", () => {
    const ps_mw = datesFor("ps", "mon_wed");
    const ya_mw = datesFor("ya", "mon_wed");
    expect(ya_mw.size).toBe(13);
    for (const [q, d] of ps_mw) expect(ya_mw.get(q)).toBe(d);
  });
});
