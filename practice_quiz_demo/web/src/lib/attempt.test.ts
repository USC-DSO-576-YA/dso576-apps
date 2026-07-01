import { describe, it, expect, vi, beforeEach } from "vitest";

// resolveStudentById is the hand-off (SSO) resolver: /api/resolve-code accepts
// { access_code_id } — the hand-off token carries only the id, never the raw
// code — and must return the same { access_code_id, student_id, section_id }
// shape as the { code } path. Here we stub the Supabase query builder so the
// test stays a pure unit test of the mapping + the "query by id" contract.

let capturedFilter: { col: string; val: unknown } | null = null;
let cannedRow: unknown = null;

vi.mock("./supabase", () => ({
  getServiceClient: () => ({
    from: () => ({
      select: () => ({
        eq: (col: string, val: unknown) => {
          capturedFilter = { col, val };
          return { maybeSingle: async () => ({ data: cannedRow, error: null }) };
        },
      }),
    }),
  }),
}));

import { resolveStudentById } from "./attempt";

beforeEach(() => {
  capturedFilter = null;
  cannedRow = null;
});

describe("resolveStudentById (SSO hand-off resolver)", () => {
  it("keys the lookup by access_codes.id and maps to the resolve-code shape", async () => {
    cannedRow = {
      id: "ac-123",
      students: {
        id: "stu-9",
        name: "Ada",
        section_id: "mon_wed",
        pinned_module_id: null,
        sections: { current_module_id: "mod-1" },
      },
    };
    const login = await resolveStudentById("ac-123");
    expect(capturedFilter).toEqual({ col: "id", val: "ac-123" });
    expect(login).not.toBeNull();
    expect(login!.access_code_id).toBe("ac-123");
    expect(login!.student_id).toBe("stu-9");
    expect(login!.section_id).toBe("mon_wed");
  });

  it("returns null for an unknown id", async () => {
    cannedRow = null;
    expect(await resolveStudentById("nope")).toBeNull();
  });

  it("returns null (no DB call) for a blank id", async () => {
    expect(await resolveStudentById("   ")).toBeNull();
    expect(capturedFilter).toBeNull();
  });
});
