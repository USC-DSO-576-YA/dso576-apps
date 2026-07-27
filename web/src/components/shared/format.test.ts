import { afterEach, describe, expect, it } from "vitest";

import { formatWhen } from "./format";

describe("formatWhen", () => {
  const origTZ = process.env.TZ;
  afterEach(() => {
    process.env.TZ = origTZ;
  });

  it("renders a date-only string on its own calendar day (no UTC off-by-one)", () => {
    // Pacific is where `new Date('2026-09-03')` (UTC midnight) slips a day back.
    process.env.TZ = "America/Los_Angeles";
    // Local Sep 3 — the day the input names — computed locale-agnostically so
    // this passes under any runner locale; the buggy UTC parse would show Sep 2.
    const expected = new Date(2026, 8, 3).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
    expect(formatWhen("2026-09-03")).toBe(expected);
  });

  it("still parses full ISO timestamps (icw_sessions times)", () => {
    expect(formatWhen("2026-09-03T18:30:00Z")).toBe(
      new Date("2026-09-03T18:30:00Z").toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      }),
    );
  });

  it("echoes an unparseable input unchanged", () => {
    expect(formatWhen("not-a-date")).toBe("not-a-date");
  });
});
