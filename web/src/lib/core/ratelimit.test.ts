import { describe, it, expect } from "vitest";
import { allow, allowAuth, clientIp } from "./ratelimit";

// The limiter keeps module-level state; every test uses its own unique IP key
// so tests stay independent.

describe("ratelimit.allow", () => {
  it("allows up to 20 hits per IP within the 10s window, then blocks", () => {
    const now = 1_000_000;
    for (let i = 0; i < 20; i++) {
      expect(allow("ip-burst", now + i)).toBe(true);
    }
    expect(allow("ip-burst", now + 100)).toBe(false);
  });

  it("frees the budget once the window has passed", () => {
    const now = 2_000_000;
    for (let i = 0; i < 20; i++) allow("ip-window", now);
    expect(allow("ip-window", now + 1)).toBe(false);
    // 10s later the old hits have aged out.
    expect(allow("ip-window", now + 10_001)).toBe(true);
  });

  it("tracks IPs independently", () => {
    const now = 3_000_000;
    for (let i = 0; i < 20; i++) allow("ip-a", now);
    expect(allow("ip-a", now)).toBe(false);
    expect(allow("ip-b", now)).toBe(true);
  });

  it("treats an empty ip as the shared 'unknown' bucket", () => {
    const now = 4_000_000;
    for (let i = 0; i < 20; i++) allow("", now);
    expect(allow("unknown", now)).toBe(false);
  });
});

describe("ratelimit.allowAuth", () => {
  it("allows up to 120 hits per IP within the 10s window, then blocks (classroom NAT)", () => {
    const now = 5_000_000;
    for (let i = 0; i < 120; i++) {
      expect(allowAuth("ip-class", now + i)).toBe(true);
    }
    expect(allowAuth("ip-class", now + 200)).toBe(false);
    // 10s later the window frees up.
    expect(allowAuth("ip-class", now + 10_200)).toBe(true);
  });

  it("uses its own bucket — exhausting the default limiter leaves auth open, and vice versa", () => {
    const now = 6_000_000;
    for (let i = 0; i < 20; i++) allow("ip-mixed", now);
    expect(allow("ip-mixed", now)).toBe(false);
    expect(allowAuth("ip-mixed", now)).toBe(true);
  });
});

describe("ratelimit.clientIp", () => {
  it("prefers the first x-forwarded-for hop", () => {
    const h = new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" });
    expect(clientIp(h)).toBe("1.2.3.4");
  });

  it("falls back to x-real-ip, then 'unknown'", () => {
    expect(clientIp(new Headers({ "x-real-ip": "9.9.9.9" }))).toBe("9.9.9.9");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
