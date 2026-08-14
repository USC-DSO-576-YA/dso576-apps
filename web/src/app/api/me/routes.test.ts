import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// /api/me/checkin route tests: requireAccount is the FIRST line of every verb
// (no cookie → 401 before any lib call); the GET returns the check-in history;
// the POST is rate-limited per STUDENT and surfaces the lib's validation
// errors. The in-app profile survey is DELETED (it is now the out-of-app
// Pre-Course Survey), so there is no /api/me/profile route anymore. lib/me/checkins itself is covered in
// lib/me/checkins.test.ts and mocked here.

const requireAccountMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAccount: (req: unknown) => requireAccountMock(req),
}));

const addCheckinMock = vi.fn();
const listCheckinsMock = vi.fn();
vi.mock("@/lib/me/checkins", () => ({
  addCheckin: (...a: unknown[]) => addCheckinMock(...a),
  listCheckins: (...a: unknown[]) => listCheckinsMock(...a),
}));

const allowMock = vi.fn();
vi.mock("@/lib/core/ratelimit", () => ({
  allow: (key: string) => allowMock(key),
}));

import { GET as CHECKIN_GET, POST as CHECKIN_POST } from "./checkin/route";

const IDENTITY = {
  access_code_id: "ac-1",
  account_id: "stu-1",
  handle: "S-K4M7X2",
  section_id: "mon_wed",
  active_module_id: "mod-3",
  instructor_note: null,
  is_preview: false,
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
  requireAccountMock.mockReset().mockResolvedValue(IDENTITY);
  addCheckinMock
    .mockReset()
    .mockResolvedValue({ status: "going_well", created_on: "2026-07-06" });
  listCheckinsMock
    .mockReset()
    .mockResolvedValue([{ status: "going_well", created_on: "2026-07-06" }]);
  allowMock.mockReset().mockReturnValue(true);
});

describe("requireAccount is the FIRST line of every verb", () => {
  it("signed out → 401, no lib call", async () => {
    requireAccountMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const responses = await Promise.all([
      CHECKIN_GET(get("/api/me/checkin")),
      CHECKIN_POST(jsonReq("/api/me/checkin", "POST", { status: "going_well" })),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "unauthorized" });
    }
    expect(listCheckinsMock).not.toHaveBeenCalled();
    expect(addCheckinMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/me/checkin", () => {
  it("returns the check-in history (dates only)", async () => {
    const r = await CHECKIN_GET(get("/api/me/checkin"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(listCheckinsMock).toHaveBeenCalledWith("stu-1", 20);
    expect(body.checkins).toEqual([{ status: "going_well", created_on: "2026-07-06" }]);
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
    const r = await CHECKIN_POST(jsonReq("/api/me/checkin", "POST", { status: "going_well" }));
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
