import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// GET /api/sections must wear the standard { ok: true, … } success envelope
// (it was one of the four bare-JSON stragglers — the client hooks reject any
// body without ok:true, so this pins the shape). It is ADMIN-ONLY — the payload
// carries instructor NAMES + the full section map, which must never be reachable
// anonymously — so requireAdmin is the FIRST line (401 before any lib read).

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const loadSectionsForApiMock = vi.fn();
const loadInstructorsMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  loadSectionsForApi: () => loadSectionsForApiMock(),
  loadInstructors: () => loadInstructorsMock(),
}));

import { GET } from "./route";

const SECTIONS = [
  { id: "mon_wed", label: "Mon/Wed", instructor_id: "ps" },
];
const INSTRUCTORS = [{ id: "ps", name: "Peng Shi" }];

function req() {
  return new NextRequest("http://localhost/api/sections");
}

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  loadSectionsForApiMock.mockReset().mockResolvedValue(SECTIONS);
  loadInstructorsMock.mockReset().mockResolvedValue(INSTRUCTORS);
});

describe("GET /api/sections", () => {
  it("requireAdmin is the FIRST line — no cookie → 401, no lib read", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(loadSectionsForApiMock).not.toHaveBeenCalled();
    expect(loadInstructorsMock).not.toHaveBeenCalled();
  });

  it("returns { ok: true, instructors, sections }", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, instructors: INSTRUCTORS, sections: SECTIONS });
  });

  it("maps a thrown error to the { error } shape (never a stack)", async () => {
    loadSectionsForApiMock.mockRejectedValue(new Error("db down"));
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server_error" });
  });
});
