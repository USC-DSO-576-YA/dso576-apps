import { describe, expect, it } from "vitest";
import { applyHomeworkDeadline } from "./deadline";

describe("applyHomeworkDeadline", () => {
  it("sets every YA section's quiz-day homework deadline to 11:00 am", () => {
    expect(applyHomeworkDeadline("2026-09-14T11:00", "ya")).toBe(
      "2026-09-14T11:00"
    );
    expect(applyHomeworkDeadline("2026-09-14T12:30", "ya")).toBe(
      "2026-09-14T11:00"
    );
    expect(applyHomeworkDeadline("2026-09-14T14:00", "ya")).toBe(
      "2026-09-14T11:00"
    );
  });

  it("keeps the scheduled quiz start for instructors without an override", () => {
    expect(applyHomeworkDeadline("2026-09-15T09:30", "ps")).toBe(
      "2026-09-15T09:30"
    );
    expect(applyHomeworkDeadline("2026-09-14T12:30", null)).toBe(
      "2026-09-14T12:30"
    );
  });

  it("fails soft for missing or malformed schedule values", () => {
    expect(applyHomeworkDeadline(null, "ya")).toBeNull();
    expect(applyHomeworkDeadline("not-a-wall-clock", "ya")).toBe(
      "not-a-wall-clock"
    );
  });
});
