import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SCHEDULE,
  resolveActiveQuiz,
  pacificWallClock,
} from "../data/schedule";
import { resolveActiveQuizFromEntries } from "./schedule-db";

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

describe("resolveActiveQuiz", () => {
  it("floors at Quiz 1 before the season starts", () => {
    expect(resolveActiveQuiz("mon_wed", "2026-08-01T00:00")).toBe(1);
    expect(resolveActiveQuiz("tue_thu", "2026-08-01T00:00")).toBe(1);
  });

  it("activates a quiz exactly at its switch time, not a minute before", () => {
    expect(resolveActiveQuiz("mon_wed", "2026-09-14T12:29")).toBe(2);
    expect(resolveActiveQuiz("mon_wed", "2026-09-14T12:30")).toBe(3);
  });

  it("handles the post-DST quizzes (Quiz 10)", () => {
    expect(resolveActiveQuiz("tue_thu", "2026-11-03T09:29")).toBe(9);
    expect(resolveActiveQuiz("tue_thu", "2026-11-03T09:30")).toBe(10);
  });

  it("settles on Quiz 13 after the last switch", () => {
    expect(resolveActiveQuiz("mon_wed", "2026-12-31T23:59")).toBe(13);
    expect(resolveActiveQuiz("tue_thu", "2026-12-31T23:59")).toBe(13);
  });
});

// Drift guard: the switch dates in schedule.ts must match the "Quiz N" rows in
// tools/build_syllabi.py SECTIONS (the source of truth for the syllabus).
describe("schedule.ts matches build_syllabi.py SECTIONS", () => {
  const py = readFileSync(
    path.join(here, "../../../../tools/build_syllabi.py"),
    "utf8"
  );

  function quizDates(sectionCode: string): Map<number, string> {
    const start = py.indexOf(`"${sectionCode}"`);
    expect(start).toBeGreaterThan(-1);
    // Slice to the next top-level section key (or end) so rows don't bleed over.
    const rest = py.slice(start + sectionCode.length);
    const nextKey = rest.search(/"\d{5}":\s*\{/);
    const block = nextKey === -1 ? rest : rest.slice(0, nextKey);

    const out = new Map<number, string>();
    const rowRe = /"([A-Za-z]{3}\s+\d{1,2}\/\d{1,2})"\s*,\s*"[^"]*"\s*,\s*"([^"]*)"/g;
    let m: RegExpExecArray | null;
    while ((m = rowRe.exec(block)) !== null) {
      const dateLabel = m[1]; // e.g. "Mon 8/31"
      const note = m[2]; // e.g. "Quiz 3 · Project: Proposal due"
      const q = /Quiz (\d+)/.exec(note);
      if (!q) continue;
      const [, md] = dateLabel.split(/\s+/);
      const [mm, dd] = md.split("/").map(Number);
      const iso = `2026-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
      out.set(Number(q[1]), iso);
    }
    return out;
  }

  it.each([
    ["mon_wed", "16314"] as const,
    ["tue_thu", "16313"] as const,
  ])("%s switch dates align", (sectionId, code) => {
    const expected = quizDates(code);
    expect(expected.size).toBe(13);
    for (const sw of SCHEDULE[sectionId as "mon_wed" | "tue_thu"]) {
      const day = sw.at.slice(0, 10); // YYYY-MM-DD
      expect(day).toBe(expected.get(sw.quiz_number));
    }
  });
});

// The DB-backed schedule reuses the same logic over rows; assert it agrees with
// resolveActiveQuiz when fed the code schedule reshaped into DB rows.
describe("resolveActiveQuizFromEntries matches resolveActiveQuiz", () => {
  const asEntries = (section: "mon_wed" | "tue_thu") =>
    SCHEDULE[section].map((s) => ({ quiz_number: s.quiz_number, advance_at: s.at }));

  it.each([
    ["mon_wed", "2026-08-01T00:00"] as const,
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
});

// Drift guard: the migration seed must match the code SCHEDULE constant exactly,
// so the DB is initialized to the same switch points the app falls back to.
describe("migration seed matches the code SCHEDULE", () => {
  const sql = readFileSync(
    path.join(here, "../../../db/migrations/202606_quiz_schedule.sql"),
    "utf8"
  );

  function seedFor(sectionId: string): Map<number, string> {
    const out = new Map<number, string>();
    const re = /\('(mon_wed|tue_thu)',\s*(\d+),\s*'([^']+)'\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql)) !== null) {
      if (m[1] === sectionId) out.set(Number(m[2]), m[3]);
    }
    return out;
  }

  it.each(["mon_wed", "tue_thu"] as const)("%s seed == schedule.ts", (sectionId) => {
    const seed = seedFor(sectionId);
    expect(seed.size).toBe(13);
    for (const sw of SCHEDULE[sectionId]) {
      expect(seed.get(sw.quiz_number)).toBe(sw.at);
    }
  });
});
