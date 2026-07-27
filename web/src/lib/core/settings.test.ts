import { describe, it, expect } from "vitest";
import { isLandingMode, resolveLandingPath, LANDING_MODES } from "./settings";

// The landing-toggle resolver + enum guard (plan §4.8, Peng 2026-07-27). The DB
// accessors (getLandingMode/setLandingMode) are exercised through the route
// tests with the service client mocked; here we pin the PURE logic that
// page.tsx redirects on — including that "auto" defers to the week-1 window and
// missing/garbage values are rejected by the guard (→ the caller defaults auto).

// Anchored to core/term.ts SETUP_LANDING_UNTIL_ISO = 2026-08-30 (Pacific).
const IN_WINDOW = new Date("2026-08-15T12:00:00-07:00"); // week 1
const AFTER_WINDOW = new Date("2026-09-15T12:00:00-07:00"); // well past week 2

describe("isLandingMode", () => {
  it("accepts exactly the three modes", () => {
    for (const m of LANDING_MODES) expect(isLandingMode(m)).toBe(true);
  });
  it("rejects anything else", () => {
    for (const v of ["", "AUTO", "home", "quiz", 1, null, undefined, {}]) {
      expect(isLandingMode(v)).toBe(false);
    }
  });
});

describe("resolveLandingPath", () => {
  it("forced modes ignore the date window", () => {
    expect(resolveLandingPath("setup", IN_WINDOW)).toBe("/setup");
    expect(resolveLandingPath("setup", AFTER_WINDOW)).toBe("/setup");
    expect(resolveLandingPath("hw", IN_WINDOW)).toBe("/hw");
    expect(resolveLandingPath("hw", AFTER_WINDOW)).toBe("/hw");
  });

  it("auto follows the week-1 window: /setup in week 1, /hw after", () => {
    expect(resolveLandingPath("auto", IN_WINDOW)).toBe("/setup");
    expect(resolveLandingPath("auto", AFTER_WINDOW)).toBe("/hw");
  });
});
