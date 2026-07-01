import { describe, it, expect, beforeAll } from "vitest";
import {
  sign,
  verify,
  safeEqual,
  signHandoff,
  verifyHandoff,
} from "./cookies";

// cookies.ts reads SESSION_SECRET at call time; set it before any test runs.
beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-for-cookies";
});

describe("sign/verify (cookies.ts)", () => {
  it("round-trips a payload without expiry", () => {
    const token = sign({ a: 1, b: "x" });
    expect(verify<{ a: number; b: string }>(token)).toEqual({ a: 1, b: "x" });
  });

  it("returns null for a tampered token", () => {
    const token = sign({ a: 1 });
    const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(verify(tampered)).toBeNull();
  });

  it("returns null for missing/malformed tokens", () => {
    expect(verify(null)).toBeNull();
    expect(verify(undefined)).toBeNull();
    expect(verify("")).toBeNull();
    expect(verify("no-dot")).toBeNull();
  });

  it("accepts a valid (not-yet-expired) signed token", () => {
    const token = sign({ access_code_id: "ac1", module_id: "w1" }, 3600);
    expect(verify(token)).toMatchObject({
      access_code_id: "ac1",
      module_id: "w1",
    });
  });

  it("rejects an expired signed token (exp in the past)", () => {
    // Negative TTL puts `exp` in the past.
    const token = sign({ access_code_id: "ac1" }, -1);
    expect(verify(token)).toBeNull();
  });

  it("the embedded exp is tamper-evident (extending it breaks the signature)", () => {
    const token = sign({ x: 1 }, -1); // expired
    // Forge a fresh payload with a future exp but reuse the old signature.
    const forgedBody = Buffer.from(
      JSON.stringify({ x: 1, exp: Math.floor(Date.now() / 1000) + 3600 }),
      "utf8"
    ).toString("base64url");
    const sig = token.slice(token.lastIndexOf(".") + 1);
    expect(verify(`${forgedBody}.${sig}`)).toBeNull();
  });
});

describe("cross-app SSO hand-off (signHandoff/verifyHandoff)", () => {
  it("round-trips the access_code_id", () => {
    const token = signHandoff({ access_code_id: "ac-123" });
    expect(verifyHandoff(token)).toEqual({ access_code_id: "ac-123" });
  });

  it("expires within ~60s (exp is set)", () => {
    const token = signHandoff({ access_code_id: "ac-123" });
    // Decode the signed body and check exp is ≤ 60s out.
    const body = token.slice(0, token.lastIndexOf("."));
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    const ttl = payload.exp - Math.floor(Date.now() / 1000);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it("rejects an expired hand-off token", () => {
    // Mint with a normal helper then fast-forward past 60s.
    const token = signHandoff({ access_code_id: "ac-123" });
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 61_000;
      expect(verifyHandoff(token)).toBeNull();
    } finally {
      Date.now = realNow;
    }
  });

  it("rejects a tampered hand-off token", () => {
    const token = signHandoff({ access_code_id: "ac-123" });
    const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(verifyHandoff(tampered)).toBeNull();
  });

  it("rejects a valid session token that is NOT tagged kind:handoff", () => {
    // A plain session cookie payload must not pass as a hand-off token.
    const sessionToken = sign({ access_code_id: "ac-123" }, 3600);
    expect(verifyHandoff(sessionToken)).toBeNull();
  });

  it("a hand-off token is not usable as anything but a hand-off (kind guard)", () => {
    const token = signHandoff({ access_code_id: "ac-123" });
    // verify() still reads it (same format), but verifyHandoff enforces the tag.
    expect(verify<{ kind?: string }>(token)?.kind).toBe("handoff");
  });
});

describe("safeEqual (cookies.ts)", () => {
  it("returns true for equal strings", () => {
    expect(safeEqual("hunter2", "hunter2")).toBe(true);
  });

  it("returns false for different strings, including different lengths", () => {
    expect(safeEqual("hunter2", "hunter3")).toBe(false);
    expect(safeEqual("short", "a-much-longer-password")).toBe(false);
    expect(safeEqual("", "x")).toBe(false);
  });

  it("returns true for two empty strings", () => {
    expect(safeEqual("", "")).toBe(true);
  });
});
