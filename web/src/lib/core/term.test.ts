import { describe, it, expect } from "vitest";
import { TERM_FALL_YEAR, TERM_START_ISO } from "./term";
import { SCHEDULE } from "../quiz/schedule";

// Term-config drift guard: when term.ts is bumped for a new year, everything
// term-keyed must move with it. The quiz fallback SCHEDULE (all its dates are
// Aug–Dec, i.e. the FALL side of the term) is the code-side copy most likely
// to be forgotten — without this test, a stale fallback would silently serve
// last year's switch dates to any section whose DB track is empty.

describe("core/term is internally consistent", () => {
  it("TERM_START_ISO falls in TERM_FALL_YEAR", () => {
    expect(TERM_START_ISO.slice(0, 4)).toBe(String(TERM_FALL_YEAR));
  });

  it("TERM_START_ISO is a valid ISO date on a Monday (weeks are Mon-start)", () => {
    expect(TERM_START_ISO).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Parse as UTC noon to dodge local-TZ date shifts.
    expect(new Date(`${TERM_START_ISO}T12:00:00Z`).getUTCDay()).toBe(1);
  });
});

describe("quiz fallback SCHEDULE belongs to the term year", () => {
  it("every switch date in every track is in TERM_FALL_YEAR", () => {
    for (const [track, switches] of Object.entries(SCHEDULE)) {
      for (const s of switches) {
        expect(
          s.at.slice(0, 4),
          `${track} quiz ${s.quiz_number} at ${s.at} — update lib/quiz/schedule.ts (and data/quiz_schedule.csv) for the new term`
        ).toBe(String(TERM_FALL_YEAR));
      }
    }
  });
});
