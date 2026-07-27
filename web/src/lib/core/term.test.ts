import { describe, it, expect } from "vitest";
import {
  TERM_FALL_YEAR,
  TERM_START_ISO,
  TERM_END_ISO,
  isTermEndingSoon,
  isSetupLandingWindow,
} from "./term";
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

  it("TERM_END_ISO is a valid ISO date after the start, in the term year", () => {
    expect(TERM_END_ISO).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(TERM_END_ISO > TERM_START_ISO).toBe(true);
    expect(TERM_END_ISO.slice(0, 4)).toBe(String(TERM_FALL_YEAR));
  });
});

describe("isTermEndingSoon (the /me final-week download nudge, plan §2.4)", () => {
  it("is false well before the term ends", () => {
    expect(isTermEndingSoon(new Date("2026-11-01T12:00:00-08:00"))).toBe(false);
  });

  it("is true inside the final two weeks (inclusive of the last day)", () => {
    // 3 days out.
    expect(isTermEndingSoon(new Date("2026-12-13T12:00:00-08:00"))).toBe(true);
    // On the last term day.
    expect(isTermEndingSoon(new Date("2026-12-16T09:00:00-08:00"))).toBe(true);
  });

  it("is false once the term is over (nothing to nudge)", () => {
    expect(isTermEndingSoon(new Date("2026-12-18T12:00:00-08:00"))).toBe(false);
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

describe("isSetupLandingWindow (signed-out landing: /setup in week 1, /hw from week 2)", () => {
  it("is true before the term and through week 1", () => {
    expect(isSetupLandingWindow(new Date("2026-08-01T12:00:00-07:00"))).toBe(true);
    expect(isSetupLandingWindow(new Date("2026-08-30T20:00:00-07:00"))).toBe(true);
  });

  it("is false from the start of week 2 (landing flips to /hw)", () => {
    expect(isSetupLandingWindow(new Date("2026-08-31T09:00:00-07:00"))).toBe(false);
  });
});
