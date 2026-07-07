import { describe, it, expect, vi, beforeEach } from "vitest";

// PREVIEW-student exclusion from the QUIZ participation column (2026-07-07
// preview mode). The roster already excludes preview ids from the studentIds
// it passes in; this covers the loader's own join-side guard — a preview
// attempt row never contributes committed counts even when its id is passed
// directly. (Pure grouping math lives in participation.test.ts.)

interface QueryCall {
  table: string;
  filters: Record<string, unknown>;
}

let resolver: (call: QueryCall) => { data?: unknown; error?: { message: string } | null };

function makeBuilder(table: string) {
  const call: QueryCall = { table, filters: {} };
  const resolve = () => ({ data: null, error: null, ...resolver(call) });
  const b = {
    select: () => b,
    eq(k: string, v: unknown) {
      call.filters[k] = v;
      return b;
    },
    in: () => b,
    order: () => b,
    range: () => b,
    maybeSingle: async () => resolve(),
    then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
      return Promise.resolve(resolve()).then(onF, onR);
    },
  };
  return b;
}

vi.mock("../db", () => ({
  getServiceClient: () => ({ from: (table: string) => makeBuilder(table) }),
}));

import { committedByStudentModule } from "./participation";

beforeEach(() => {
  resolver = (call) => {
    if (call.table === "attempts") {
      return {
        data: [
          { id: "at-real", student_id: "stu-real", module_id: "m3", students: { preview_owner: null } },
          { id: "at-prev", student_id: "stu-prev", module_id: "m3", students: { preview_owner: "ps" } },
        ],
      };
    }
    if (call.table === "attempt_items") {
      return {
        data: [
          { id: "it-1", attempt_id: "at-real" },
          { id: "it-2", attempt_id: "at-real" },
          { id: "it-3", attempt_id: "at-prev" }, // preview commit — must not count
          { id: "it-4", attempt_id: "at-prev" },
        ],
      };
    }
    return { data: null };
  };
});

describe("committedByStudentModule — preview attempts count nowhere", () => {
  it("drops preview-student attempts even when their id is passed in", async () => {
    const counts = await committedByStudentModule(["stu-real", "stu-prev"]);
    expect(counts.get("stu-real")?.get("m3")).toBe(2);
    expect(counts.has("stu-prev")).toBe(false); // committed items orphaned + ignored
  });
});
