import { describe, it, expect } from "vitest";
import { formatDueBefore } from "./HomeworkView";

// The /hw due-line formatter: `hw_due_before` is a Pacific wall-clock
// "YYYY-MM-DDTHH:MM" (the homework deadline on this module's quiz day). It must be
// string-parsed — never timezone-shifted — and fail soft to null so the page
// can fall back to the static "due before this module's quiz" copy.

describe("formatDueBefore", () => {
  it("formats a wall-clock string as weekday + date + 12h time", () => {
    // 2026-09-09 is a Wednesday (the Labor-Day-week Mon/Wed quiz day).
    expect(formatDueBefore("2026-09-09T12:30")).toBe("Wed, Sep 9, 12:30 pm");
    expect(formatDueBefore("2026-09-22T09:30")).toBe("Tue, Sep 22, 9:30 am");
  });

  it("handles noon and midnight without 0 o'clock artifacts", () => {
    expect(formatDueBefore("2026-09-09T12:00")).toBe("Wed, Sep 9, 12:00 pm");
    expect(formatDueBefore("2026-09-09T00:05")).toBe("Wed, Sep 9, 12:05 am");
  });

  it("returns null on null or anything malformed (static-copy fallback)", () => {
    expect(formatDueBefore(null)).toBeNull();
    expect(formatDueBefore("")).toBeNull();
    expect(formatDueBefore("2026-09-09")).toBeNull();
    expect(formatDueBefore("soon-ish")).toBeNull();
  });
});
