import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Admin /api/admin/hw* route tests: requireAdmin is the FIRST line (no cookie
// → 401 before any lib call) and section scope is enforced (ps/ya only touch
// their sections; 'all' everything). The hw lib + core/sections are mocked —
// their own behavior is covered in lib/hw/homework.test.ts.

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const canActMock = vi.fn();
const scopedSectionsMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  canActOnSection: (scope: string, id: string) => canActMock(scope, id),
  scopedSections: (scope: string) => scopedSectionsMock(scope),
}));

const listWeeksMock = vi.fn();
const upsertMock = vi.fn();
const copyMock = vi.fn();
const provisionMock = vi.fn();
vi.mock("@/lib/hw/homework", () => ({
  listWeeks: (...a: unknown[]) => listWeeksMock(...a),
  upsertHomeworkWeek: (...a: unknown[]) => upsertMock(...a),
  copyHomeworkWeek: (...a: unknown[]) => copyMock(...a),
  provisionSectionWeek: (...a: unknown[]) => provisionMock(...a),
}));

import { GET, PATCH } from "./route";
import { POST as COPY } from "./copy/route";
import { POST as PROVISION } from "./provision/route";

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
  requireAdminMock.mockReset().mockReturnValue({ scope: "ya" });
  canActMock.mockReset().mockResolvedValue(true);
  scopedSectionsMock.mockReset().mockResolvedValue([{ id: "ya_a", instructor_id: "ya" }]);
  listWeeksMock.mockReset().mockResolvedValue([{ quiz_number: 1 }]);
  upsertMock.mockReset().mockResolvedValue(undefined);
  copyMock.mockReset().mockResolvedValue(undefined);
  provisionMock.mockReset().mockResolvedValue({ total: 0, results: [] });
});

describe("requireAdmin is the FIRST line of every verb", () => {
  it("no/invalid admin cookie → 401, no lib call", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const responses = await Promise.all([
      GET(get("/api/admin/hw?section=ya_a")),
      PATCH(jsonReq("/api/admin/hw", "PATCH", { section_id: "ya_a", quiz_number: 1, patch: {} })),
      COPY(jsonReq("/api/admin/hw/copy", "POST", { from_section: "ya_a", to_sections: ["ya_b"], quiz_number: 1 })),
      PROVISION(jsonReq("/api/admin/hw/provision", "POST", { section_id: "ya_a", quiz_number: 1 })),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "unauthorized" });
    }
    expect(listWeeksMock).not.toHaveBeenCalled();
    expect(upsertMock).not.toHaveBeenCalled();
    expect(copyMock).not.toHaveBeenCalled();
    expect(provisionMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/hw", () => {
  it("without ?section returns the SCOPE-FILTERED section picker", async () => {
    const r = await GET(get("/api/admin/hw"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(scopedSectionsMock).toHaveBeenCalledWith("ya");
    expect(body.sections).toEqual([{ id: "ya_a", instructor_id: "ya" }]);
    expect(body.weeks).toBeUndefined();
  });

  it("an out-of-scope ?section → 403 (weeks never read)", async () => {
    canActMock.mockResolvedValue(false);
    const r = await GET(get("/api/admin/hw?section=mon_wed"));
    expect(r.status).toBe(403);
    expect(canActMock).toHaveBeenCalledWith("ya", "mon_wed");
    expect(listWeeksMock).not.toHaveBeenCalled();
  });

  it("in scope → the week grid (listWeeks runs ensureDefaultWeeks on first view)", async () => {
    const r = await GET(get("/api/admin/hw?section=ya_a"));
    const body = await r.json();
    expect(listWeeksMock).toHaveBeenCalledWith("ya_a");
    expect(body.weeks).toEqual([{ quiz_number: 1 }]);
  });
});

describe("PATCH /api/admin/hw", () => {
  it("forwards the caller's SCOPE into the lib (which re-enforces it)", async () => {
    const r = await PATCH(
      jsonReq("/api/admin/hw", "PATCH", {
        section_id: "ya_a",
        quiz_number: 3,
        patch: { repo_prefix: "03-x" },
      })
    );
    expect(r.status).toBe(200);
    expect(upsertMock).toHaveBeenCalledWith("ya", "ya_a", 3, { repo_prefix: "03-x" });
  });

  it("a lib scope rejection surfaces as 403", async () => {
    upsertMock.mockRejectedValue(new HttpError(403, "forbidden"));
    const r = await PATCH(
      jsonReq("/api/admin/hw", "PATCH", { section_id: "mon_wed", quiz_number: 3, patch: {} })
    );
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "forbidden" });
  });

  it("malformed body → 400", async () => {
    const r = await PATCH(jsonReq("/api/admin/hw", "PATCH", { quiz_number: "x" }));
    expect(r.status).toBe(400);
    expect(upsertMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/hw/copy + /provision", () => {
  it("copy forwards scope + args", async () => {
    const r = await COPY(
      jsonReq("/api/admin/hw/copy", "POST", {
        from_section: "ya_a",
        to_sections: ["ya_b", "ya_c"],
        quiz_number: 5,
      })
    );
    expect(r.status).toBe(200);
    expect(copyMock).toHaveBeenCalledWith("ya", "ya_a", ["ya_b", "ya_c"], 5);
  });

  it("provision forwards scope + the 15-student chunk limit and returns the report", async () => {
    provisionMock.mockResolvedValue({
      section_id: "ya_a",
      quiz_number: 2,
      total: 2,
      invited: 1,
      skipped: 1,
      errors: 0,
      note: null,
      results: [{ name: "A", status: "invited" }, { name: "B", status: "skipped" }],
      done: false,
      remaining: 3,
    });
    const r = await PROVISION(
      jsonReq("/api/admin/hw/provision", "POST", { section_id: "ya_a", quiz_number: 2 })
    );
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(provisionMock).toHaveBeenCalledWith("ya", "ya_a", 2, { limit: 15 });
    expect(body.results).toHaveLength(2);
    expect(body.skipped).toBe(1);
    // done/remaining pass through so the admin client can keep looping.
    expect(body.done).toBe(false);
    expect(body.remaining).toBe(3);
  });

  it("provision scope rejection from the lib → 403", async () => {
    provisionMock.mockRejectedValue(new HttpError(403, "forbidden"));
    const r = await PROVISION(
      jsonReq("/api/admin/hw/provision", "POST", { section_id: "mon_wed", quiz_number: 2 })
    );
    expect(r.status).toBe(403);
  });
});
