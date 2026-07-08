import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// Cron auth tests (review-gate T2). The invariants: an UNSET CRON_SECRET in
// production fails closed (401, the advance never runs); a wrong bearer is
// 401; the correct bearer proceeds (advance + heartbeat). The compare is a
// LOCAL constant-time bearer compare — it must not depend on SESSION_SECRET
// (every test here runs with it UNSET to pin that down).

const advanceMock = vi.fn();
const healthMock = vi.fn();
vi.mock("@/lib/quiz/advance", () => ({
  advanceSectionsBySchedule: () => advanceMock(),
  recordCronHealth: (...a: unknown[]) => healthMock(...a),
}));

import { GET } from "./route";

function req(auth?: string) {
  return new NextRequest("http://localhost/api/cron/advance-sections", {
    headers: auth ? { authorization: auth } : {},
  });
}

const ENV_KEYS = ["CRON_SECRET", "VERCEL_ENV", "SESSION_SECRET"] as const;
let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  // UNSET on purpose: cron auth must work without SESSION_SECRET (a missing
  // session secret must never 500 a CRON_SECRET-valid request).
  delete process.env.SESSION_SECRET;
  delete process.env.CRON_SECRET;
  delete process.env.VERCEL_ENV;
  advanceMock.mockReset().mockResolvedValue([]);
  healthMock.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

describe("GET /api/cron/advance-sections auth", () => {
  it("UNSET secret in production fails closed: 401, advance never runs", async () => {
    process.env.VERCEL_ENV = "production";
    const r = await GET(req("Bearer anything"));
    expect(r.status).toBe(401);
    expect(advanceMock).not.toHaveBeenCalled();
    expect(healthMock).not.toHaveBeenCalled();
  });

  it("wrong bearer → 401, advance never runs", async () => {
    process.env.CRON_SECRET = "the-real-secret";
    const r = await GET(req("Bearer wrong-secret"));
    expect(r.status).toBe(401);
    expect(advanceMock).not.toHaveBeenCalled();
  });

  it("missing Authorization header → 401 when a secret is set", async () => {
    process.env.CRON_SECRET = "the-real-secret";
    const r = await GET(req());
    expect(r.status).toBe(401);
    expect(advanceMock).not.toHaveBeenCalled();
  });

  it("correct bearer proceeds: advance runs + heartbeat recorded", async () => {
    process.env.CRON_SECRET = "the-real-secret";
    advanceMock.mockResolvedValue([{ section: "mon_wed", from: 2, to: 3 }]);
    const r = await GET(req("Bearer the-real-secret"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.ok).toBe(true);
    expect(body.changed).toEqual([{ section: "mon_wed", from: 2, to: 3 }]);
    expect(healthMock).toHaveBeenCalledWith("advance-sections", "ok", "changed=1");
  });

  it("a FAILED advance records an 'error' heartbeat (last_status must never stay 'ok') and 500s", async () => {
    process.env.CRON_SECRET = "the-real-secret";
    advanceMock.mockRejectedValue(new Error("schedule read blew up"));
    const r = await GET(req("Bearer the-real-secret"));
    expect(r.status).toBe(500);
    expect(healthMock).toHaveBeenCalledWith(
      "advance-sections",
      "error",
      "schedule read blew up"
    );
  });

  it("unset secret OUTSIDE production still runs (local dev convenience)", async () => {
    const r = await GET(req());
    expect(r.status).toBe(200);
    expect(advanceMock).toHaveBeenCalled();
  });

  it("a CRON_SECRET-valid request succeeds even with SESSION_SECRET unset (no hidden dependency)", async () => {
    expect(process.env.SESSION_SECRET).toBeUndefined(); // pinned by beforeEach
    process.env.VERCEL_ENV = "production";
    process.env.CRON_SECRET = "the-real-secret";
    const r = await GET(req("Bearer the-real-secret"));
    expect(r.status).toBe(200);
    expect(advanceMock).toHaveBeenCalled();
  });
});
