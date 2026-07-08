import { describe, it, expect, vi, beforeEach } from "vitest";

// GET /api/sections must wear the standard { ok: true, … } success envelope
// (it was one of the four bare-JSON stragglers — the client hooks reject any
// body without ok:true, so this pins the shape).

const loadSectionsForApiMock = vi.fn();
const loadInstructorsMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  loadSectionsForApi: () => loadSectionsForApiMock(),
  loadInstructors: () => loadInstructorsMock(),
}));

import { GET } from "./route";

const SECTIONS = [
  { id: "mon_wed", label: "Mon/Wed", instructor_id: "ps", enrollment_open: true },
];
const INSTRUCTORS = [{ id: "ps", name: "Peng Shi" }];

beforeEach(() => {
  loadSectionsForApiMock.mockReset().mockResolvedValue(SECTIONS);
  loadInstructorsMock.mockReset().mockResolvedValue(INSTRUCTORS);
});

describe("GET /api/sections", () => {
  it("returns { ok: true, instructors, sections }", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, instructors: INSTRUCTORS, sections: SECTIONS });
  });

  it("maps a thrown error to the { error } shape (never a stack)", async () => {
    loadSectionsForApiMock.mockRejectedValue(new Error("db down"));
    const res = await GET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server_error" });
  });
});
