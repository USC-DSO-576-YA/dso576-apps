import { describe, it, expect, vi, beforeEach } from "vitest";
import { isInScope, sectionsInScope, loadRealSections, loadSectionsForApi } from "./sections";

// --- Fake Supabase query builder that records how the section list is filtered.
// A single chainable, thenable object: `await db.from(...).select(...)...order()`
// resolves to `{ data, error }`. We capture the .eq / .or calls to assert which
// rows the loader asks the DB for.
const REAL_ROW = {
  id: "mon_wed",
  label: "Mon/Wed",
  instructor_id: "ps",
  meeting_days: "mon_wed",
  meeting_time: "10:00",
  enrollment_open: true,
  instructors: { name: "Peng", github_org: "USC-DSO-576-PS" },
};
const SHARED_ROW = {
  id: "debug",
  label: "Debug",
  instructor_id: null,
  meeting_days: null,
  meeting_time: null,
  enrollment_open: true,
  instructors: null,
};

let lastCalls: { eq: [string, unknown][]; or: string[] };

function makeBuilder(rows: unknown[]) {
  const calls = { eq: [] as [string, unknown][], or: [] as string[] };
  lastCalls = calls;
  const builder = {
    select: () => builder,
    eq: (col: string, val: unknown) => {
      calls.eq.push([col, val]);
      return builder;
    },
    or: (expr: string) => {
      calls.or.push(expr);
      return builder;
    },
    order: () => builder,
    then: (resolve: (r: { data: unknown[]; error: null }) => unknown) =>
      resolve({ data: rows, error: null }),
  };
  return builder;
}

const fromRows = vi.fn();
vi.mock("./supabase", () => ({
  getServiceClient: () => ({ from: () => fromRows() }),
}));

beforeEach(() => {
  fromRows.mockReset();
});

describe("loadRealSections (real-only — feeds the cron/advance path)", () => {
  it("filters to is_real=true and never pulls the shared NULL bucket", async () => {
    fromRows.mockReturnValue(makeBuilder([REAL_ROW]));
    const rows = await loadRealSections();
    expect(lastCalls.eq).toContainEqual(["is_real", true]);
    expect(lastCalls.or).toHaveLength(0); // no OR instructor_id.is.null clause
    expect(rows.map((r) => r.id)).toEqual(["mon_wed"]);
  });
});

describe("loadSectionsForApi (GET /api/sections — real + shared bucket)", () => {
  it("selects is_real=true OR instructor_id IS NULL and includes the shared section", async () => {
    fromRows.mockReturnValue(makeBuilder([REAL_ROW, SHARED_ROW]));
    const rows = await loadSectionsForApi();
    // The DB filter must union the shared (null-instructor) bucket, not gate on is_real alone.
    expect(lastCalls.or).toHaveLength(1);
    expect(lastCalls.or[0]).toContain("instructor_id.is.null");
    expect(lastCalls.or[0]).toContain("is_real.eq.true");
    expect(lastCalls.eq).toHaveLength(0);
    // The returned list carries the shared debug section (instructor_id null).
    const shared = rows.find((r) => r.id === "debug");
    expect(shared).toBeDefined();
    expect(shared?.instructor_id).toBeNull();
  });
});

// Admin scope model (plan §2.2/§3.2/D2): 'all' (super-admin) sees/writes every
// section; a scoped instructor sees their own sections PLUS the shared bucket
// (instructor_id IS NULL, e.g. debug), and nothing of the other instructor.

const ps = { id: "mon_wed", instructor_id: "ps" };
const ya = { id: "ya_a", instructor_id: "ya" };
const shared = { id: "debug", instructor_id: null };

describe("isInScope (visibility + write predicate)", () => {
  it("super-admin ('all') passes for every section", () => {
    expect(isInScope("all", ps)).toBe(true);
    expect(isInScope("all", ya)).toBe(true);
    expect(isInScope("all", shared)).toBe(true);
  });

  it("a scoped instructor passes their own sections", () => {
    expect(isInScope("ya", ya)).toBe(true);
    expect(isInScope("ps", ps)).toBe(true);
  });

  it("ya REJECTS a ps section (and vice versa)", () => {
    expect(isInScope("ya", ps)).toBe(false);
    expect(isInScope("ps", ya)).toBe(false);
  });

  it("a scoped instructor always sees the shared NULL bucket", () => {
    expect(isInScope("ya", shared)).toBe(true);
    expect(isInScope("ps", shared)).toBe(true);
  });
});

describe("sectionsInScope (filter)", () => {
  const all = [ps, ya, shared];

  it("super-admin gets everything", () => {
    expect(sectionsInScope("all", all)).toEqual(all);
  });

  it("ya gets her sections + shared, never ps's", () => {
    expect(sectionsInScope("ya", all)).toEqual([ya, shared]);
  });

  it("ps gets his sections + shared, never ya's", () => {
    expect(sectionsInScope("ps", all)).toEqual([ps, shared]);
  });
});
