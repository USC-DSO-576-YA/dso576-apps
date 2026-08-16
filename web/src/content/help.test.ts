import { describe, expect, it } from "vitest";
import { HELP_ENTRIES } from "./help";

// help.ts is pure content and had NO test — so a syntax error in it reached
// `npm run build` instead of `npm test` (2026-08-16: an unescaped quote inside
// a double-quoted `fix` string). Importing the module at all is most of the
// value here; the shape checks are the cheap extras.
describe("help hub entries", () => {
  it("every entry has a unique id, a title, a symptom and a fix", () => {
    expect(HELP_ENTRIES.length).toBeGreaterThan(0);
    const ids = new Set<string>();
    for (const e of HELP_ENTRIES) {
      expect(e.id, JSON.stringify(e)).toBeTruthy();
      expect(ids.has(e.id), `duplicate help id: ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.title, e.id).toBeTruthy();
      expect(e.symptom, e.id).toBeTruthy();
      expect(e.fix, e.id).toBeTruthy();
    }
  });

  it("no entry cites a setup chapter by NUMBER — chapters get reordered", () => {
    // The survey moved twice in three days; a "Setup Stage 3" pointer silently
    // became wrong both times. Name the chapter instead.
    const numbered = HELP_ENTRIES.filter((e) =>
      /\b(setup )?(stage|chapter) \d/i.test(`${e.title} ${e.symptom} ${e.fix}`)
    ).map((e) => e.id);
    expect(numbered).toEqual([]);
  });

  it("the Pre-Course Survey entry names Qualtrics, not Brightspace", () => {
    const e = HELP_ENTRIES.find((x) => x.id === "pre-course-survey")!;
    expect(e.fix.toLowerCase()).toContain("qualtrics");
    expect(e.fix.toLowerCase()).not.toContain("brightspace");
  });
});
