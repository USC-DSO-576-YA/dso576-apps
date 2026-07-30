import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseDateText } from "../hw/currentWeek";

// Quiz-date duplication guard (week-1 polish, issue #3 item 4). The SAME quiz
// dates are hand-maintained in two places: data/quiz_schedule.csv (the actual
// per-track open dates, seeded by seed_core.py) and data/calendar.csv `note`
// strings ("Quiz 3", rendered on /calendar). This test cross-checks them via
// data/sections.json (section_id → instructor_id + meeting_days track) so a
// future edit to either file can't silently diverge the DISPLAYED quiz date
// from the actual open time. parseDateText is the very parser /calendar's
// current-week logic uses, so the comparison matches what students see.
// (Cross-feature import quiz→hw is fine here: layers.test.ts guards source
// files only, and this is a data-consistency test, not runtime code.)

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, "../../../../data");

interface SectionRec {
  id: string;
  instructor_id: string;
  meeting_days: string;
  is_real: boolean;
}

const sections = (
  JSON.parse(readFileSync(path.join(dataDir, "sections.json"), "utf8")) as SectionRec[]
).filter((s) => s.is_real);

// quiz_schedule.csv → track "instructor_id,meeting_days" → (quiz_number → ISO date).
const scheduleByTrack = new Map<string, Map<number, string>>();
for (const line of readFileSync(path.join(dataDir, "quiz_schedule.csv"), "utf8")
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.trim())
  .filter(Boolean)) {
  const [instructor_id, meeting_days, quiz_number, quiz_date] = line
    .split(",")
    .map((c) => c.trim());
  const track = `${instructor_id},${meeting_days}`;
  if (!scheduleByTrack.has(track)) scheduleByTrack.set(track, new Map());
  scheduleByTrack.get(track)!.set(Number(quiz_number), quiz_date);
}

// calendar.csv → section_id → rows. Fail loudly on any structural surprise
// (a comma inside a field would silently mis-split — assert exactly 6 cells).
const calendarBySection = new Map<string, { date_text: string; note: string }[]>();
for (const line of readFileSync(path.join(dataDir, "calendar.csv"), "utf8")
  .split(/\r?\n/)
  .slice(1)
  .filter((l) => l.trim())) {
  const cells = line.split(",");
  expect(cells, `calendar.csv row is not 6 plain cells: ${line}`).toHaveLength(6);
  const [section_id, , , date_text, , note] = cells.map((c) => c.trim());
  if (!calendarBySection.has(section_id)) calendarBySection.set(section_id, []);
  calendarBySection.get(section_id)!.push({ date_text, note });
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

describe("data/calendar.csv quiz notes agree with data/quiz_schedule.csv", () => {
  it("every real section has a calendar and a schedule track", () => {
    expect(sections.length).toBeGreaterThan(0);
    for (const s of sections) {
      expect(
        calendarBySection.has(s.id),
        `section ${s.id} has no calendar.csv rows`
      ).toBe(true);
      expect(
        scheduleByTrack.has(`${s.instructor_id},${s.meeting_days}`),
        `section ${s.id} has no quiz_schedule.csv track ${s.instructor_id},${s.meeting_days}`
      ).toBe(true);
    }
  });

  it.each(sections.map((s) => [s.id, s] as const))(
    "%s: each 'Quiz N' note falls on that track's quiz_date",
    (_id, s) => {
      const schedule = scheduleByTrack.get(`${s.instructor_id},${s.meeting_days}`)!;
      const seen = new Map<number, string>(); // quiz_number → date_text
      for (const row of calendarBySection.get(s.id)!) {
        const m = /\bQuiz (\d+)\b/.exec(row.note);
        if (!m) continue; // "no quiz" / non-quiz notes
        const n = Number(m[1]);
        expect(
          seen.has(n),
          `section ${s.id}: Quiz ${n} noted twice (${seen.get(n)} and ${row.date_text})`
        ).toBe(false);
        seen.set(n, row.date_text);

        const iso = schedule.get(n);
        expect(iso, `section ${s.id}: Quiz ${n} has no quiz_schedule.csv row`).toBeDefined();
        const [y, mo, d] = iso!.split("-").map(Number);

        // The displayed date (year inferred exactly as /calendar renders it)
        // must be the actual open date…
        const shown = parseDateText(row.date_text);
        expect(
          shown,
          `section ${s.id}: Quiz ${n} calendar date "${row.date_text}" is unparseable`
        ).not.toBeNull();
        expect(
          [shown!.getFullYear(), shown!.getMonth() + 1, shown!.getDate()],
          `section ${s.id}: Quiz ${n} shows "${row.date_text}" but quiz_schedule.csv says ${iso}`
        ).toEqual([y, mo, d]);

        // …and its weekday word must match that date too.
        const weekday = new Date(y, mo - 1, d).getDay();
        expect(
          row.date_text.startsWith(WEEKDAY[weekday]),
          `section ${s.id}: Quiz ${n} "${row.date_text}" is not a ${WEEKDAY[weekday]} (${iso})`
        ).toBe(true);
      }

      // Both directions: every scheduled quiz is noted exactly once.
      expect(
        [...seen.keys()].sort((a, b) => a - b),
        `section ${s.id}: calendar quiz notes ≠ scheduled quiz numbers`
      ).toEqual([...schedule.keys()].sort((a, b) => a - b));
    }
  );
});
