import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// POST /api/auth/login route test (FERPA de-identification plan §4.1). Code-only.
// The classifier is REAL (imported from core/identifier) so normalization +
// shape rejection are exercised end-to-end; only the DB-backed identity calls +
// cookie + rate limiter are mocked. The server error space is exactly
// ok / bad_code / rate_limited — nothing distinguishes a handle, bad chars, a
// wrong shape, or an unknown code (enumeration resistance).

const resolveMock = vi.fn();
const markFirstLoginMock = vi.fn();
vi.mock("@/lib/core/identity", () => ({
  resolveAccountByCode: (...a: unknown[]) => resolveMock(...a),
  markFirstLogin: (...a: unknown[]) => markFirstLoginMock(...a),
}));

const setCookieMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  setAccountSessionCookie: (...a: unknown[]) => setCookieMock(...a),
  clearAccountSessionCookie: vi.fn(),
}));

let allowResult = true;
vi.mock("@/lib/core/ratelimit", () => ({
  allowAuth: () => allowResult,
  clientIp: () => "1.2.3.4",
}));

import { POST } from "./route";

const IDENTITY = {
  access_code_id: "ac-1",
  account_id: "st-1",
  handle: "S-K4M7X2",
  section_id: "mon_wed",
  active_module_id: "m3",
  instructor_note: null,
  is_preview: false,
};

function post(body: unknown) {
  return new NextRequest("http://localhost/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  allowResult = true;
  resolveMock.mockReset().mockResolvedValue(IDENTITY);
  markFirstLoginMock.mockReset().mockResolvedValue(undefined);
  setCookieMock.mockReset();
});

describe("POST /api/auth/login", () => {
  it("accepts a normalized code (dashes/spaces/lowercase) → ok, sets cookie, stamps first login once", async () => {
    const r = await POST(post({ code: "  abcd-efgh-jkmn " }));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.ok).toBe(true);
    expect(d.identity.handle).toBe("S-K4M7X2");
    // Resolver received the fully-normalized code value.
    expect(resolveMock).toHaveBeenCalledWith("ABCDEFGHJKMN");
    expect(markFirstLoginMock).toHaveBeenCalledTimes(1);
    expect(markFirstLoginMock).toHaveBeenCalledWith("st-1");
    expect(setCookieMock).toHaveBeenCalledWith(expect.anything(), { access_code_id: "ac-1" });
  });

  it("uniform bad_code for an unknown (well-formed) code", async () => {
    resolveMock.mockResolvedValue(null);
    const r = await POST(post({ code: "ABCDEFGHJKMN" }));
    expect(r.status).toBe(401);
    expect((await r.json()).error).toBe("bad_code");
    expect(markFirstLoginMock).not.toHaveBeenCalled();
  });

  it("uniform bad_code for a WRONG-SHAPE entry — never queries the DB", async () => {
    const r = await POST(post({ code: "ABCD" }));
    expect(r.status).toBe(401);
    expect((await r.json()).error).toBe("bad_code");
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("uniform bad_code for a HANDLE typed into the code field (no server hint)", async () => {
    const r = await POST(post({ code: "S-K4M7X2" }));
    expect(r.status).toBe(401);
    expect((await r.json()).error).toBe("bad_code");
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("uniform bad_code for an entry with excluded characters", async () => {
    const r = await POST(post({ code: "ABCD-EFGH-JKM0" }));
    expect(r.status).toBe(401);
    expect((await r.json()).error).toBe("bad_code");
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("NEVER accepts identity fields — an email/github body is just a missing code", async () => {
    const r = await POST(post({ email: "jo@usc.edu", github_username: "octocat" }));
    expect(r.status).toBe(401);
    expect((await r.json()).error).toBe("bad_code");
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("rate limited → 429 rate_limited before any lookup", async () => {
    allowResult = false;
    const r = await POST(post({ code: "ABCDEFGHJKMN" }));
    expect(r.status).toBe(429);
    expect((await r.json()).error).toBe("rate_limited");
    expect(resolveMock).not.toHaveBeenCalled();
  });
});
