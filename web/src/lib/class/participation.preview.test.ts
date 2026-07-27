import { describe, it, expect, vi, beforeEach } from "vitest";

// PREVIEW-student exclusion from the IN-CLASS participation column (2026-07-07
// preview mode). Same shape as the quiz-side guard test: the roster already
// keeps preview ids out of accountIds, but the loader's join-side guard must
// hold even when a preview id is passed directly — a preview submission never
// contributes to any rate. (Pure rate math lives in participation.test.ts.)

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

import { loadClassParticipation } from "./participation";

beforeEach(() => {
  resolver = (call) => {
    if (call.table === "icw_sessions") {
      return {
        data: [
          { id: "ses-1", section_id: "mon_wed" },
          { id: "ses-2", section_id: "mon_wed" },
        ],
      };
    }
    if (call.table === "icw_submissions") {
      return {
        data: [
          {
            id: "sub-1",
            account_id: "stu-real",
            icw_sessions: { section_id: "mon_wed" },
            accounts: { preview_owner: null },
          },
          {
            id: "sub-2",
            account_id: "stu-prev", // preview submission — must not count
            icw_sessions: { section_id: "mon_wed" },
            accounts: { preview_owner: "ps" },
          },
        ],
      };
    }
    return { data: null };
  };
});

describe("loadClassParticipation — preview submissions count nowhere", () => {
  it("drops preview-student submissions even when their id is passed in", async () => {
    const part = await loadClassParticipation(["stu-real", "stu-prev"]);
    expect(part.sessions).toHaveLength(2); // sessions still returned (held is per-account)
    expect(part.submitted_by_account.get("stu-real")?.get("mon_wed")).toBe(1);
    expect(part.submitted_by_account.has("stu-prev")).toBe(false);
  });
});
