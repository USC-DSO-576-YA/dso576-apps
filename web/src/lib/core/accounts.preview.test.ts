import { describe, it, expect, vi, beforeEach } from "vitest";

// PREVIEW-account exclusion from the Accounts roster. Peng's rule: preview
// accounts are counted NOWHERE — they must never appear in listRosterAccounts,
// whose ids feed the Accounts tab, the at-risk CSV, the overview counts, AND
// both participation loaders. The app is pseudonymous: rows carry a handle, no
// name/email/github.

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
  id: "acc-real",
  handle: "S-AAA111",
  section_id: "mon_wed",
  created_on: "2026-07-01",
  first_login_on: "2026-07-02",
  instructor_note: null,
  preview_owner: null,
  access_codes: { id: "ac-1" },
};

const PREVIEW = {
  id: "acc-prev",
  handle: "S-PREVWP",
  section_id: "mon_wed", // parked in a REAL section — still excluded
  created_on: "2026-07-07",
  first_login_on: null,
  instructor_note: null,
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
    instructors: { name: "Peng Shi", github_org: null },
  },
];

beforeEach(() => {
  resolver = (call) => {
    if (call.table === "accounts") return { data: [REAL, PREVIEW] };
    if (call.table === "sections") return { data: SECTIONS };
    return { data: null };
  };
});

describe("listRosterAccounts excludes preview accounts (counted NOWHERE)", () => {
  it("super-admin roster: the preview row never appears", async () => {
    const rows = await listRosterAccounts("all");
    expect(rows.map((r) => r.id)).toEqual(["acc-real"]);
    expect(rows[0].handle).toBe("S-AAA111");
    expect(rows[0].has_code).toBe(true);
  });

  it("owning instructor's roster: their OWN preview account is excluded too", async () => {
    const rows = await listRosterAccounts("ps");
    expect(rows.map((r) => r.id)).toEqual(["acc-real"]);
  });
});
