// Copied from practice_quiz_demo/web/src/lib/cookies.test.ts — keep in sync.
import { describe, it, expect, beforeAll } from "vitest";
import { sign, verify, safeEqual, signHandoff, verifyHandoff } from "./cookies";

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
    const token = sign({ admin: true }, 3600);
    expect(verify(token)).toMatchObject({ admin: true });
  });

  it("rejects an expired signed token (exp in the past)", () => {
    const token = sign({ admin: true }, -1);
    expect(verify(token)).toBeNull();
  });

  it("the embedded exp is tamper-evident (extending it breaks the signature)", () => {
    const token = sign({ x: 1 }, -1); // expired
    const forgedBody = Buffer.from(
      JSON.stringify({ x: 1, exp: Math.floor(Date.now() / 1000) + 3600 }),
      "utf8"
    ).toString("base64url");
    const sig = token.slice(token.lastIndexOf(".") + 1);
    expect(verify(`${forgedBody}.${sig}`)).toBeNull();
  });
});

describe("signHandoff / verifyHandoff (cross-app SSO token, §3.4)", () => {
  it("round-trips an access_code_id", () => {
    const token = signHandoff({ access_code_id: "acc-123" });
    expect(verifyHandoff(token)).toEqual({ access_code_id: "acc-123" });
  });

  it("rejects a plain session token replayed as a hand-off (missing kind)", () => {
    // A full session cookie is sign({access_code_id}) with NO kind:"handoff".
    const sessionToken = sign({ access_code_id: "acc-123" }, 3600);
    expect(verifyHandoff(sessionToken)).toBeNull();
  });

  it("rejects a token whose kind is not 'handoff'", () => {
    const other = sign({ access_code_id: "acc-123", kind: "session" }, 60);
    expect(verifyHandoff(other)).toBeNull();
  });

  it("rejects an expired hand-off token", () => {
    const token = sign({ access_code_id: "acc-123", kind: "handoff" }, -1);
    expect(verifyHandoff(token)).toBeNull();
  });

  it("rejects a tampered hand-off token", () => {
    const token = signHandoff({ access_code_id: "acc-123" });
    const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(verifyHandoff(tampered)).toBeNull();
  });

  it("rejects missing/empty tokens", () => {
    expect(verifyHandoff(null)).toBeNull();
    expect(verifyHandoff(undefined)).toBeNull();
    expect(verifyHandoff("")).toBeNull();
  });

  it("a hand-off token is NOT accepted as a full session (kind leaks through verify)", () => {
    // The receiver's session reader (verify) can see the kind tag, so an app can
    // refuse to treat a hand-off token as a durable session if it wants to.
    const token = signHandoff({ access_code_id: "acc-123" });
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
