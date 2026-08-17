import { describe, it, expect, vi, beforeEach } from "vitest";

// Sample-settings reads (admin Quizzes card). The load-bearing assertion here
// is question retirement (202617_question_retirement.sql): pool_size is a
// head-count of ACTIVE questions only — a retired row must not inflate the
// card's pool / supports-K / R. Mocked DB — never the live one.

interface QueryCall {
  table: string;
  op: "select" | "update";
  columns?: string;
  selectOpts?: Record<string, unknown>;
  filters: Record<string, unknown>;
  values?: unknown;
}

interface QueryResult {
  data?: unknown;
  count?: number | null;
  error?: { message: string } | null;
}

let resolver: (call: QueryCall) => QueryResult;
const calls: QueryCall[] = [];

function makeBuilder(table: string) {
  const call: QueryCall = { table, op: "select", filters: {} };
  const resolve = () => {
    calls.push(call);
    return { data: null, count: null, error: null, ...resolver(call) };
  };
  const b = {
    select(cols: string, opts?: Record<string, unknown>) {
      call.columns = cols;
      call.selectOpts = opts;
      return b;
    },
    update(values: unknown) {
      call.op = "update";
      call.values = values;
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
    order: () => b,
    maybeSingle: async () => resolve(),
    then(onF: (v: QueryResult) => unknown, onR?: (e: unknown) => unknown) {
      return Promise.resolve(resolve()).then(onF, onR);
    },
  };
  return b;
}

vi.mock("../db", () => ({
  getServiceClient: () => ({ from: (table: string) => makeBuilder(table) }),
}));

import {
  buildSampleSettingsRow,
  listSampleSettings,
  updateSampleSettings,
} from "./sampleSettings";

beforeEach(() => {
  calls.length = 0;
  resolver = () => ({ data: null });
});

const MOD = {
  id: "m1",
  quiz_number: 1, slug: "ps-quiz-01", instructor_id: "ps",
  label: "Quiz 1 — Test",
  required_count: 2,
  sample_size_override: null,
  expected_samples: 6,
};

describe("buildSampleSettingsRow (pure)", () => {
  it("derives S / supports-K / E_eff / R through samples.ts", () => {
    expect(buildSampleSettingsRow(MOD, 20)).toMatchObject({
      module_id: "m1",
      pool_size: 20,
      sample_size: 2, // no override → the seed's required_count
      samples_supported: 10, // ceil(20 / 2)
      effective_expected: 6,
      required_total: 12, // min(2 × 6, 20)
    });
  });
});

describe("pool_size counts ACTIVE questions only (202617 retirement)", () => {
  it("listSampleSettings head-counts with .is('retired_on', null)", async () => {
    resolver = (call) => {
      if (call.table === "modules") return { data: [MOD] };
      if (call.table === "questions") {
        expect(call.selectOpts).toMatchObject({ count: "exact", head: true });
        expect(call.filters.module_id).toBe("m1");
        // The active-only filter — retired rows never inflate the pool.
        expect("retired_on" in call.filters).toBe(true);
        expect(call.filters.retired_on).toBeNull();
        return { count: 7 };
      }
      throw new Error(`unexpected table ${call.table}`);
    };
    const rows = await listSampleSettings();
    expect(rows).toHaveLength(1);
    expect(rows[0].pool_size).toBe(7);
    expect(rows[0].required_total).toBe(7); // min(2 × 6, ACTIVE pool 7)
  });

  it("updateSampleSettings re-reads the ACTIVE pool for the refreshed row", async () => {
    resolver = (call) => {
      if (call.table === "modules" && call.op === "update") {
        expect(call.values).toEqual({ sample_size_override: 3, expected_samples: 6 });
        return { data: { ...MOD, sample_size_override: 3 } };
      }
      if (call.table === "questions") {
        expect(call.filters.retired_on).toBeNull();
        return { count: 9 };
      }
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    const row = await updateSampleSettings("m1", {
      sample_size_override: 3,
      expected_samples: 6,
    });
    expect(row?.pool_size).toBe(9);
    expect(row?.sample_size).toBe(3); // the override wins
    expect(row?.required_total).toBe(9); // min(3 × 6, ACTIVE pool 9)
  });

  it("updateSampleSettings on an unknown module returns null without a pool read", async () => {
    resolver = (call) => {
      if (call.table === "modules" && call.op === "update") return { data: null };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    expect(
      await updateSampleSettings("ghost", { sample_size_override: null, expected_samples: 6 })
    ).toBeNull();
    expect(calls.filter((c) => c.table === "questions")).toHaveLength(0);
  });
});
