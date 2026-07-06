import { describe, it, expect } from "vitest";
import { homeworkJustCompleted, checkinStale, CHECKIN_STALE_DAYS } from "./nudge";

const DAY = 24 * 60 * 60 * 1000;

describe("homeworkJustCompleted (the /quiz nudge condition)", () => {
  it("fires exactly when the committed count crosses required_count", () => {
    expect(homeworkJustCompleted(9, 10, 10)).toBe(true);
    expect(homeworkJustCompleted(0, 10, 10)).toBe(true); // bulk cross still counts
    expect(homeworkJustCompleted(9, 11, 10)).toBe(true); // overshoot counts
  });

  it("does NOT fire below the threshold", () => {
    expect(homeworkJustCompleted(3, 4, 10)).toBe(false);
    expect(homeworkJustCompleted(0, 9, 10)).toBe(false);
  });

  it("does NOT fire when the set was ALREADY complete (no nag on reload)", () => {
    expect(homeworkJustCompleted(10, 10, 10)).toBe(false);
    expect(homeworkJustCompleted(10, 11, 10)).toBe(false); // extra practice after
  });

  it("never fires for a zero/negative required count", () => {
    expect(homeworkJustCompleted(0, 1, 0)).toBe(false);
    expect(homeworkJustCompleted(0, 1, -1)).toBe(false);
  });
});

describe("checkinStale (the /hw nudge condition)", () => {
  const now = Date.UTC(2026, 6, 6, 12, 0, 0); // 2026-07-06T12:00Z

  it("never checked in → stale", () => {
    expect(checkinStale(null, now)).toBe(true);
  });

  it("older than 7 days → stale", () => {
    const eightDaysAgo = new Date(now - 8 * DAY).toISOString();
    expect(checkinStale(eightDaysAgo, now)).toBe(true);
  });

  it("recent check-in → not stale", () => {
    const twoDaysAgo = new Date(now - 2 * DAY).toISOString();
    expect(checkinStale(twoDaysAgo, now)).toBe(false);
  });

  it("exactly at the 7-day boundary is NOT yet stale (strictly older-than)", () => {
    const boundary = new Date(now - CHECKIN_STALE_DAYS * DAY).toISOString();
    expect(checkinStale(boundary, now)).toBe(false);
    expect(checkinStale(new Date(now - CHECKIN_STALE_DAYS * DAY - 1).toISOString(), now)).toBe(
      true
    );
  });

  it("an unparseable timestamp counts as stale (nudge rather than hide)", () => {
    expect(checkinStale("not-a-date", now)).toBe(true);
  });
});
