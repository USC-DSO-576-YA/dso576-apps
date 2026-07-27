import { describe, it, expect, vi, beforeEach } from "vitest";

// PREVIEW-student exclusion from the roster (2026-07-07 preview mode; the
// pure-logic roster tests live in roster.test.ts and stay DB-free). Peng's
// rule: preview students are counted NOWHERE — they must never appear in
// listRosterAccounts, whose ids feed the Roster tab, the CSV export, the
// overview student counts, AND both participation loaders.

interface QueryCall {
  table: string;
  op: string;
  filters: Record<string, unknown>;
}

let resolver: (call: QueryCall) => { data?: unknown; error?: { message: string } | null };

function makeBuilder(table: string) {
  const call: QueryCall = { table, op: "select", filters: {} };
  const resolve = () => ({ data: null, error: null, ...resolver(call) });
  const b = {
    select: () => b,
    eq(k: string, v: unknown) {
      call.filters[k] = v;
      return b;
    },
    in: () => b,
    or: () => b,
    order: () => b,
    maybeSingle: async () => resolve(),
    single: async () => resolve(),
    then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
      return Promise.resolve(resolve()).then(onF, onR);
    },
  };
  return b;
}

vi.mock("../db", () => ({
  getServiceClient: () => ({ from: (table: string) => makeBuilder(table) }),
}));

import { listRosterAccounts } from "./accounts";

const REAL = {
  id: "stu-real",
  name: "Ada Lovelace",
  email: "ada@usc.edu",
  section_id: "mon_wed",
  github_username: "ada-l",
  on_roster: true,
  created_at: "2026-07-01T00:00:00Z",
  preview_owner: null,
  access_codes: { id: "ac-1" },
};

const PREVIEW = {
  id: "stu-prev",
  name: "Peng (preview)",
  email: null,
  section_id: "mon_wed", // parked in a REAL section — still excluded
  github_username: null,
  on_roster: true,
  created_at: "2026-07-07T00:00:00Z",
  preview_owner: "ps",
  access_codes: { id: "ac-prev" },
};

const SECTIONS = [
  {
    id: "mon_wed",
    label: "Peng — Mon/Wed 12:30pm",
    instructor_id: "ps",
    meeting_days: "mon_wed",
    meeting_time: "12:30",
    enrollment_open: true,
    instructors: { name: "Peng Shi", github_org: null },
  },
];

beforeEach(() => {
  resolver = (call) => {
    if (call.table === "accounts") return { data: [REAL, PREVIEW] };
    if (call.table === "sections") return { data: SECTIONS };
    if (call.table === "cw_repos") return { data: [] };
    return { data: null };
  };
});

describe("listRosterAccounts excludes preview students (counted NOWHERE)", () => {
  it("super-admin roster: the preview row never appears", async () => {
    const rows = await listRosterAccounts("all");
    expect(rows.map((r) => r.id)).toEqual(["stu-real"]);
  });

  it("owning instructor's roster: their OWN preview student is excluded too", async () => {
    const rows = await listRosterAccounts("ps");
    expect(rows.map((r) => r.id)).toEqual(["stu-real"]);
  });
});
