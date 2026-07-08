import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { sign } from "./cookies";
import {
  readAdminSession,
  checkAdminCredentials,
  ADMIN_COOKIE,
} from "./session";
import { INSTRUCTOR_IDS, adminPasswordEnvVar } from "../core/instructors";

// Admin scope + credential mapping tests. Both are DERIVED from
// core/instructors.ts INSTRUCTOR_IDS — every test loops the array, so adding
// a 3rd instructor (one id + one env var + one DB row) is covered for free.
// Env is mocked per-test; no DB, no live secrets.

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-for-session";
});

function reqWithAdminCookie(token: string): NextRequest {
  return new NextRequest("http://localhost/api/admin/anything", {
    headers: { cookie: `${ADMIN_COOKIE}=${token}` },
  });
}

describe("readAdminSession scope validation (auth/session.ts)", () => {
  it("accepts scope 'all' and every instructor id", () => {
    for (const scope of ["all", ...INSTRUCTOR_IDS]) {
      const req = reqWithAdminCookie(sign({ scope }, 3600));
      expect(readAdminSession(req)).toEqual({ scope });
    }
  });

  it("rejects unknown scopes, wrong case, and non-string scopes", () => {
    for (const scope of ["zz", "PS", "admin", "", 1, null, ["ps"]]) {
      const req = reqWithAdminCookie(sign({ scope }, 3600));
      expect(readAdminSession(req)).toBeNull();
    }
  });

  it("rejects a missing cookie and a tagged (kind-bearing) token", () => {
    expect(readAdminSession(new NextRequest("http://localhost/"))).toBeNull();
    const tagged = reqWithAdminCookie(sign({ scope: "all", kind: "other" }, 3600));
    expect(readAdminSession(tagged)).toBeNull();
  });
});

describe("checkAdminCredentials (auth/session.ts)", () => {
  beforeEach(() => {
    process.env.ADMIN_PASSWORD = "pw-all";
    for (const id of INSTRUCTOR_IDS) {
      process.env[adminPasswordEnvVar(id)] = `pw-${id}`;
    }
  });

  it("maps every instructor id to its ADMIN_PASSWORD_<ID> env var and scope", () => {
    for (const id of INSTRUCTOR_IDS) {
      expect(checkAdminCredentials(id, `pw-${id}`)).toEqual({
        ok: true,
        session: { scope: id },
      });
      // Username is trimmed + case-normalized.
      expect(checkAdminCredentials(` ${id.toUpperCase()} `, `pw-${id}`)).toEqual({
        ok: true,
        session: { scope: id },
      });
      // The right password for the WRONG instructor never crosses over.
      expect(checkAdminCredentials(id, "pw-all")).toEqual({
        ok: false,
        error: "invalid",
      });
    }
  });

  it("maps 'admin' and blank to ADMIN_PASSWORD → scope 'all'", () => {
    expect(checkAdminCredentials("admin", "pw-all")).toEqual({
      ok: true,
      session: { scope: "all" },
    });
    expect(checkAdminCredentials("", "pw-all")).toEqual({
      ok: true,
      session: { scope: "all" },
    });
  });

  it("rejects unknown usernames outright (no trial match against any password)", () => {
    expect(checkAdminCredentials("zz", "pw-all")).toEqual({
      ok: false,
      error: "invalid",
    });
    for (const id of INSTRUCTOR_IDS) {
      expect(checkAdminCredentials("zz", `pw-${id}`)).toEqual({
        ok: false,
        error: "invalid",
      });
    }
  });

  it("an unset password env var is not_configured, never a match", () => {
    for (const id of INSTRUCTOR_IDS) {
      delete process.env[adminPasswordEnvVar(id)];
      expect(checkAdminCredentials(id, "")).toEqual({
        ok: false,
        error: "not_configured",
      });
    }
  });
});
