import { describe, it, expect } from "vitest";
import { cronUnhealthy, cronWindowOpen, type OpsCron } from "./OverviewTab";

// The advance-sections backstop runs every 5 min on WEEKDAYS 15:00-23:59 UTC
// (web/vercel.json). Health has to be judged against that cadence: the old flat
// 36h threshold was sized for the pre-Pro daily fires and would stay green
// through most of a dead weekend, while a flat short threshold would go red
// every night. (Peng, 2026-08-17.)

const cron = (last_status: string | null, last_success_at: string | null): OpsCron => ({
  name: "advance-sections",
  last_status,
  last_success_at,
  detail: null,
});
const ok = (iso: string) => cron("ok", iso);

describe("cronWindowOpen", () => {
  it("is open on a weekday inside 15:00-23:59 UTC", () => {
    expect(cronWindowOpen(new Date("2026-09-09T15:00:00Z"))).toBe(true);
    expect(cronWindowOpen(new Date("2026-09-09T23:59:00Z"))).toBe(true);
  });
  it("is closed overnight and at weekends", () => {
    expect(cronWindowOpen(new Date("2026-09-09T14:59:00Z"))).toBe(false);
    expect(cronWindowOpen(new Date("2026-09-10T03:00:00Z"))).toBe(false);
    expect(cronWindowOpen(new Date("2026-09-12T18:00:00Z"))).toBe(false); // Saturday
    expect(cronWindowOpen(new Date("2026-09-13T18:00:00Z"))).toBe(false); // Sunday
  });
});

describe("cronUnhealthy", () => {
  it("flags a missing, never-reported or errored heartbeat", () => {
    expect(cronUnhealthy(null)).toBe(true);
    expect(cronUnhealthy(cron("error", new Date().toISOString()))).toBe(true);
    expect(cronUnhealthy(cron("ok", null))).toBe(true);
  });

  it("in-window: healthy at 5 min quiet, red at 35", () => {
    const now = new Date("2026-09-09T20:00:00Z"); // Wed, mid-window
    expect(cronUnhealthy(ok("2026-09-09T19:55:00Z"), now)).toBe(false);
    expect(cronUnhealthy(ok("2026-09-09T19:25:00Z"), now)).toBe(true);
  });

  it("does not flash red in the first minutes of the window", () => {
    // Monday 15:02 UTC, last success Friday night — the window has only just
    // opened, so the first fire has not been missed yet.
    const monday = new Date("2026-09-14T15:02:00Z");
    expect(cronUnhealthy(ok("2026-09-11T23:55:00Z"), monday)).toBe(false);
    // …but half an hour in with still nothing, it is genuinely late.
    expect(cronUnhealthy(ok("2026-09-11T23:55:00Z"), new Date("2026-09-14T15:31:00Z"))).toBe(true);
  });

  it("stays green through a normal night and weekend", () => {
    // Overnight: last fire 23:55 UTC, now 06:00 UTC — ~6h, expected.
    expect(cronUnhealthy(ok("2026-09-09T23:55:00Z"), new Date("2026-09-10T06:00:00Z"))).toBe(false);
    // Sunday afternoon after a Friday-night last fire (~63h) — expected.
    expect(cronUnhealthy(ok("2026-09-11T23:55:00Z"), new Date("2026-09-13T18:00:00Z"))).toBe(false);
  });

  it("goes red for a cron that died before the weekend", () => {
    // Last success Thursday morning; by Sunday that is >80h.
    expect(cronUnhealthy(ok("2026-09-10T15:00:00Z"), new Date("2026-09-13T23:59:00Z"))).toBe(true);
  });
});
