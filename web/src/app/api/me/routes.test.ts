import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// /api/me/* route tests: requireStudent is the FIRST line of every verb (no
// cookie → 401 before any lib call); the profile PATCH forwards only the five
// known fields; the checkin POST is rate-limited per STUDENT and surfaces the
// lib's validation errors. lib/me itself is covered in lib/me/profile.test.ts
// and mocked here.

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const getProfileMock = vi.fn();
const upsertProfileMock = vi.fn();
const addCheckinMock = vi.fn();
const listCheckinsMock = vi.fn();
vi.mock("@/lib/me/profile", () => ({
  getProfile: (...a: unknown[]) => getProfileMock(...a),
  upsertProfile: (...a: unknown[]) => upsertProfileMock(...a),
  addCheckin: (...a: unknown[]) => addCheckinMock(...a),
  listCheckins: (...a: unknown[]) => listCheckinsMock(...a),
}));

const listReposMock = vi.fn();
vi.mock("@/lib/core/github", () => ({
  listReposForStudent: (...a: unknown[]) => listReposMock(...a),
}));

const allowMock = vi.fn();
vi.mock("@/lib/core/ratelimit", () => ({
  allow: (key: string) => allowMock(key),
}));

import { GET as PROFILE_GET, PATCH as PROFILE_PATCH } from "./profile/route";
import { POST as CHECKIN_POST } from "./checkin/route";

const IDENTITY = {
  access_code_id: "ac-1",
  student_id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  active_module_id: "mod-3",
};

const PROFILE = {
  preferred_name: "JT",
  background: "",
  interests: "",
  goals: "",
  anything_else: "",
  updated_at: "2026-07-01T00:00:00Z",
};

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}
function jsonReq(url: string, method: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  requireStudentMock.mockReset().mockResolvedValue(IDENTITY);
  getProfileMock.mockReset().mockResolvedValue(PROFILE);
  upsertProfileMock.mockReset().mockResolvedValue(PROFILE);
  addCheckinMock
    .mockReset()
    .mockResolvedValue({ status: "going_well", created_at: "2026-07-06T00:00:00Z" });
  listCheckinsMock
    .mockReset()
    .mockResolvedValue([{ status: "going_well", created_at: "2026-07-06T00:00:00Z" }]);
  listReposMock.mockReset().mockResolvedValue([
    {
      student_id: "stu-1",
      kind: "01-onboarding",
      repo_full_name: "USC-DSO-576-PS/01-onboarding-jtrojan",
      repo_url: "https://github.com/USC-DSO-576-PS/01-onboarding-jtrojan",
      github_username: "jt",
      org: "USC-DSO-576-PS",
      status: "invited",
      error: null,
    },
  ]);
  allowMock.mockReset().mockReturnValue(true);
});

describe("requireStudent is the FIRST line of every verb", () => {
  it("signed out → 401, no lib call", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const responses = await Promise.all([
      PROFILE_GET(get("/api/me/profile")),
      PROFILE_PATCH(jsonReq("/api/me/profile", "PATCH", { goals: "x" })),
      CHECKIN_POST(jsonReq("/api/me/checkin", "POST", { status: "going_well" })),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "unauthorized" });
    }
    expect(getProfileMock).not.toHaveBeenCalled();
    expect(upsertProfileMock).not.toHaveBeenCalled();
    expect(addCheckinMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/me/profile", () => {
  it("returns profile + check-ins + last_checkin_at + client-safe repos", async () => {
    const r = await PROFILE_GET(get("/api/me/profile"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.profile).toEqual(PROFILE);
    expect(body.last_checkin_at).toBe("2026-07-06T00:00:00Z");
    expect(body.provisionable).toBe(true);
    // Repos are mapped: link fields only, never the raw error/org bookkeeping.
    expect(body.repos).toEqual([
      {
        kind: "01-onboarding",
        repo_full_name: "USC-DSO-576-PS/01-onboarding-jtrojan",
        repo_url: "https://github.com/USC-DSO-576-PS/01-onboarding-jtrojan",
        status: "invited",
      },
    ]);
  });

  it("debug student (NULL email) → provisionable false (§5d note)", async () => {
    requireStudentMock.mockResolvedValue({ ...IDENTITY, email: null });
    listCheckinsMock.mockResolvedValue([]);
    const r = await PROFILE_GET(get("/api/me/profile"));
    const body = await r.json();
    expect(body.provisionable).toBe(false);
    expect(body.last_checkin_at).toBeNull();
  });
});

describe("PATCH /api/me/profile", () => {
  it("forwards ONLY the five known fields to upsertProfile", async () => {
    const r = await PROFILE_PATCH(
      jsonReq("/api/me/profile", "PATCH", {
        preferred_name: "JT",
        goals: "learn",
        student_id: "someone-else", // must be dropped — identity comes from the cookie
        is_admin: true, // junk keys never reach the lib
      })
    );
    expect(r.status).toBe(200);
    expect(upsertProfileMock).toHaveBeenCalledWith("stu-1", {
      preferred_name: "JT",
      goals: "learn",
    });
  });

  it("malformed body → 400 before the lib", async () => {
    const r = await PROFILE_PATCH(
      new NextRequest("http://localhost/api/me/profile", { method: "PATCH", body: "not json" })
    );
    expect(r.status).toBe(400);
    expect(upsertProfileMock).not.toHaveBeenCalled();
  });

  it("lib validation errors surface with their status (too_long → 400)", async () => {
    upsertProfileMock.mockRejectedValue(new HttpError(400, "too_long"));
    const r = await PROFILE_PATCH(jsonReq("/api/me/profile", "PATCH", { goals: "xxx" }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "too_long" });
  });
});

describe("POST /api/me/checkin", () => {
  it("records the check-in and returns the refreshed history", async () => {
    const r = await CHECKIN_POST(
      jsonReq("/api/me/checkin", "POST", { status: "struggling", message: "help" })
    );
    expect(r.status).toBe(200);
    expect(addCheckinMock).toHaveBeenCalledWith("stu-1", "struggling", "help");
    const body = await r.json();
    expect(body.checkin.status).toBe("going_well"); // whatever the lib returned
    expect(body.checkins).toHaveLength(1);
  });

  it("is rate-limited PER STUDENT (429, lib never called)", async () => {
    allowMock.mockReturnValue(false);
    const r = await CHECKIN_POST(
      jsonReq("/api/me/checkin", "POST", { status: "going_well" })
    );
    expect(r.status).toBe(429);
    expect(allowMock).toHaveBeenCalledWith("checkin:stu-1");
    expect(addCheckinMock).not.toHaveBeenCalled();
  });

  it("lib validation surfaces (bad_status → 400)", async () => {
    addCheckinMock.mockRejectedValue(new HttpError(400, "bad_status"));
    const r = await CHECKIN_POST(jsonReq("/api/me/checkin", "POST", { status: "meh" }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "bad_status" });
  });
});
