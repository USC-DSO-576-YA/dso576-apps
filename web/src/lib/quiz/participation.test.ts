import { describe, it, expect, vi, beforeEach } from "vitest";

// Quiz participation column math (plan §6): committed items on the CURRENT
// quiz. The grouping is per (student, module); the roster route picks each
// student's section's current module out of the map. currentModuleBySection
// now also derives the sample-quiz denominator R = min(S × E, pool) per
// module (SAMPLE_QUIZZES_PLAN.md — every consumer goes through samples.ts),
// so the DB half is covered here too (mocked DB — never the live one).

interface QueryCall {
  table: string;
  columns?: string;
  filters: Record<string, unknown>;
  inFilters: Record<string, unknown[]>;
}

let resolver: (call: QueryCall) => { data?: unknown; error?: { message: string } | null };
const calls: QueryCall[] = [];

function makeBuilder(table: string) {
  const call: QueryCall = { table, filters: {}, inFilters: {} };
  const resolve = () => {
    calls.push(call);
    return { data: null, error: null, ...resolver(call) };
  };
  const b = {
    select(cols: string) {
      call.columns = cols;
      return b;
    },
    eq(k: string, v: unknown) {
      call.filters[k] = v;
      return b;
    },
    is(k: string, v: unknown) {
      call.filters[k] = v; // .is("retired_on", null) records as a null filter
      return b;
    },
    in(k: string, v: unknown[]) {
      call.inFilters[k] = v;
      return b;
    },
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

import { currentModuleBySection, groupCommittedByModule } from "./participation";

beforeEach(() => {
  calls.length = 0;
  resolver = () => ({ data: null });
});

describe("groupCommittedByModule", () => {
  const attempts = [
    { id: "at1", account_id: "a", module_id: "m1" },
    { id: "at2", account_id: "a", module_id: "m2" },
    { id: "at3", account_id: "b", module_id: "m1" },
  ];

  it("counts committed items per student per module", () => {
    const grouped = groupCommittedByModule(attempts, [
      { attempt_id: "at1" },
      { attempt_id: "at1" },
      { attempt_id: "at2" },
      { attempt_id: "at3" },
    ]);
    expect(grouped.get("a")?.get("m1")).toBe(2);
    expect(grouped.get("a")?.get("m2")).toBe(1);
    expect(grouped.get("b")?.get("m1")).toBe(1);
  });

  it("an attempt with no committed items contributes nothing (opened ≠ worked)", () => {
    const grouped = groupCommittedByModule(attempts, [{ attempt_id: "at3" }]);
    expect(grouped.get("a")).toBeUndefined();
    expect(grouped.get("b")?.get("m1")).toBe(1);
  });

  it("orphan committed rows (unknown attempt) are ignored", () => {
    const grouped = groupCommittedByModule(attempts, [{ attempt_id: "nope" }]);
    expect(grouped.size).toBe(0);
  });
});

// --- currentModuleBySection: R per section's current module ----------------

/** A section row with (or without) its joined current module. */
function sectionRow(
  id: string,
  mod:
    | {
        id: string;
        quiz_number: number;
        required_count: number;
        expected_samples: number;
        sample_size_override: number | null;
      }
    | null
) {
  return { id, modules: mod };
}

/** n question rows for a module (the pool the grouped count sees). */
function questionsFor(moduleId: string, n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `${moduleId}-q${i}`, module_id: moduleId }));
}

function sectionsResolver(sections: unknown[], questions: unknown[]) {
  return (call: QueryCall) => {
    if (call.table === "sections") {
      // The join must carry the app-owned sample settings for samples.ts.
      expect(call.columns).toContain("expected_samples");
      expect(call.columns).toContain("sample_size_override");
      return { data: sections };
    }
    if (call.table === "questions") {
      // The R denominator counts ACTIVE questions only (202617 retirement):
      // the pool read must carry .is("retired_on", null).
      expect(call.filters.retired_on).toBeNull();
      return {
        data: questions.filter((q) =>
          (call.inFilters.module_id ?? []).includes((q as { module_id: string }).module_id)
        ),
      };
    }
    throw new Error(`unexpected table ${call.table}`);
  };
}

describe("currentModuleBySection — required_total is the sample-quiz R", () => {
  it("override module: seed 10, override 2, E 6, pool 151 → R 12", async () => {
    resolver = sectionsResolver(
      [
        sectionRow("mon_wed", {
          id: "m1",
          quiz_number: 1,
          required_count: 10,
          expected_samples: 6,
          sample_size_override: 2,
        }),
      ],
      questionsFor("m1", 151)
    );
    const out = await currentModuleBySection();
    expect(out.get("mon_wed")).toEqual({ module_id: "m1", quiz_number: 1, required_total: 12 });
  });

  it("legacy module (E 1, no override): R = required_count", async () => {
    resolver = sectionsResolver(
      [
        sectionRow("tue_thu", {
          id: "m3",
          quiz_number: 3,
          required_count: 5,
          expected_samples: 1,
          sample_size_override: null,
        }),
      ],
      questionsFor("m3", 40)
    );
    const out = await currentModuleBySection();
    expect(out.get("tue_thu")?.required_total).toBe(5); // min(5 × 1, 40)
  });

  it("small pool caps R at the pool (completion stays reachable)", async () => {
    resolver = sectionsResolver(
      [
        sectionRow("mon_wed", {
          id: "m2",
          quiz_number: 2,
          required_count: 2,
          expected_samples: 6, // wants 12 …
          sample_size_override: null,
        }),
      ],
      questionsFor("m2", 5) // … but the pool has 5
    );
    const out = await currentModuleBySection();
    expect(out.get("mon_wed")?.required_total).toBe(5);
  });

  it("two sections sharing one module count its pool once; unset module → null, no questions read", async () => {
    const mod = {
      id: "m1",
      quiz_number: 1,
      required_count: 2,
      expected_samples: 6,
      sample_size_override: null,
    };
    resolver = sectionsResolver(
      [sectionRow("mon_wed", mod), sectionRow("tue_thu", mod), sectionRow("online", null)],
      questionsFor("m1", 20)
    );
    const out = await currentModuleBySection();
    expect(out.get("mon_wed")?.required_total).toBe(12); // min(2 × 6, 20)
    expect(out.get("tue_thu")?.required_total).toBe(12);
    expect(out.get("online")).toBeNull();
    // ONE grouped question read, de-duplicated module ids.
    const qCalls = calls.filter((c) => c.table === "questions");
    expect(qCalls).toHaveLength(1);
    expect(qCalls[0].inFilters.module_id).toEqual(["m1"]);
  });

  it("no section has a current module → all null and the questions table is never read", async () => {
    resolver = sectionsResolver([sectionRow("mon_wed", null)], []);
    const out = await currentModuleBySection();
    expect(out.get("mon_wed")).toBeNull();
    expect(calls.some((c) => c.table === "questions")).toBe(false);
  });
});
