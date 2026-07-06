import { describe, it, expect, beforeAll } from "vitest";
import { sign, verify, safeEqual } from "./cookies";

// cookies.ts reads SESSION_SECRET at call time; set it before any test runs.
beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-for-cookies";
});

describe("sign/verify (auth/cookies.ts)", () => {
  it("round-trips a payload without expiry", () => {
    const token = sign({ a: 1, b: "x" });
    expect(verify<{ a: number; b: string }>(token)).toEqual({ a: 1, b: "x" });
  });

  it("round-trips a session-shaped payload", () => {
    const token = sign({ access_code_id: "ac-123" }, 3600);
    expect(verify(token)).toMatchObject({ access_code_id: "ac-123" });
  });

  it("returns null for a tampered token", () => {
    const token = sign({ a: 1 });
    const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(verify(tampered)).toBeNull();
  });

  it("returns null for a tampered body (signature no longer matches)", () => {
    const token = sign({ access_code_id: "ac-123" });
    const sig = token.slice(token.lastIndexOf(".") + 1);
    const forgedBody = Buffer.from(
      JSON.stringify({ access_code_id: "ac-EVIL" }),
      "utf8"
    ).toString("base64url");
    expect(verify(`${forgedBody}.${sig}`)).toBeNull();
  });

  it("returns null for missing/malformed tokens", () => {
    expect(verify(null)).toBeNull();
    expect(verify(undefined)).toBeNull();
    expect(verify("")).toBeNull();
    expect(verify("no-dot")).toBeNull();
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

  it("a ~120-day TTL token verifies and expires past its horizon", () => {
    const ttl = 60 * 60 * 24 * 120;
    const token = sign({ access_code_id: "ac1" }, ttl);
    expect(verify(token)).toMatchObject({ access_code_id: "ac1" });
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + (ttl + 5) * 1000;
      expect(verify(token)).toBeNull();
    } finally {
      Date.now = realNow;
    }
  });
});

describe("safeEqual (auth/cookies.ts)", () => {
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
