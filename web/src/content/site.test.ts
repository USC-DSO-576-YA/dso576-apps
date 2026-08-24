import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { syllabusUrlForSection } from "./site";

describe("syllabusUrlForSection", () => {
  it.each([
    ["ya_a", "/syllabi/dso576-fall-2026-section-16315.pdf"],
    ["ya_b", "/syllabi/dso576-fall-2026-section-16316.pdf"],
    ["ya_c", "/syllabi/dso576-fall-2026-section-16317.pdf"],
  ])("maps %s to its own section syllabus", (sectionId, expected) => {
    expect(syllabusUrlForSection(sectionId)).toBe(expected);
    expect(existsSync(path.join(process.cwd(), "public", expected))).toBe(true);
  });

  it("does not invent a link for an unpublished or missing section", () => {
    expect(syllabusUrlForSection("mon_wed")).toBeNull();
    expect(syllabusUrlForSection(null)).toBeNull();
  });
});
