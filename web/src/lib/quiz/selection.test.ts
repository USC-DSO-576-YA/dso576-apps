import { describe, it, expect } from "vitest";
import { randomPermutation, buildPoolOrder } from "./selection";
import type { QuestionMeta } from "./types";

// Route-rotation dealer invariants (SAMPLE_QUIZZES_PLAN.md, "Pool ordering"):
// one question per route per pass (routes ascending), exhausted routes
// skipped, whole pool dealt exactly once, and the ROUTE sequence identical
// for every student — randomness only reorders questions WITHIN a route.

/** Deterministic LCG so within-route choice is reproducible in tests. */
function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Pool with the given per-route sizes, e.g. { A: 3, B: 2 }. */
function buildPool(sizes: Record<string, number>): QuestionMeta[] {
  const pool: QuestionMeta[] = [];
  for (const [route, count] of Object.entries(sizes)) {
    for (let i = 0; i < count; i++) {
      pool.push({ id: `${route}-${String(i).padStart(2, "0")}`, route });
    }
  }
  return pool;
}

const routeSequence = (pool: QuestionMeta[], rand: () => number) => {
  const byId = new Map(pool.map((q) => [q.id, q]));
  return buildPoolOrder(pool, rand).map((o) => byId.get(o.question_id)!.route);
};

describe("buildPoolOrder: route-rotation dealer", () => {
  it("deals one per route per pass, skipping exhausted routes: A(3),B(2),C(1) → A,B,C,A,B,A", () => {
    const pool = buildPool({ A: 3, B: 2, C: 1 });
    expect(routeSequence(pool, seededRand(1))).toEqual(["A", "B", "C", "A", "B", "A"]);
  });

  it("routes rotate in ascending route-id order regardless of pool order", () => {
    // Same pool, reversed input order — the dealer sorts routes itself.
    const pool = buildPool({ A: 3, B: 2, C: 1 }).reverse();
    expect(routeSequence(pool, seededRand(7))).toEqual(["A", "B", "C", "A", "B", "A"]);
  });

  it("deals the entire pool exactly once with contiguous order_index", () => {
    const pool = buildPool({ A: 5, B: 3, C: 4, D: 1 });
    for (let run = 0; run < 50; run++) {
      const ordered = buildPoolOrder(pool);
      expect(ordered).toHaveLength(pool.length);
      expect(new Set(ordered.map((o) => o.question_id)).size).toBe(pool.length);
      expect(ordered.map((o) => o.order_index)).toEqual(ordered.map((_, i) => i));
    }
  });

  it("the ROUTE sequence is identical across different rands (equivalent-per-student)", () => {
    const pool = buildPool({ A: 4, B: 1, C: 3, F: 2 });
    const seqA = routeSequence(pool, seededRand(42));
    const seqB = routeSequence(pool, seededRand(1337));
    expect(seqB).toEqual(seqA);
    // ... and matches plain Math.random runs too.
    for (let run = 0; run < 25; run++) {
      expect(routeSequence(pool, Math.random)).toEqual(seqA);
    }
  });

  it("randomness only permutes WITHIN a route: each route's own questions fill its slots", () => {
    const pool = buildPool({ A: 3, B: 2 });
    const byId = new Map(pool.map((q) => [q.id, q]));
    for (let run = 0; run < 50; run++) {
      const ordered = buildPoolOrder(pool);
      const dealtByRoute: Record<string, string[]> = {};
      for (const o of ordered) {
        const q = byId.get(o.question_id)!;
        (dealtByRoute[q.route] ??= []).push(q.id);
      }
      expect([...dealtByRoute.A].sort()).toEqual(["A-00", "A-01", "A-02"]);
      expect([...dealtByRoute.B].sort()).toEqual(["B-00", "B-01"]);
    }
  });

  it("handles a lopsided partial pool: long tail after short routes exhaust", () => {
    const pool = buildPool({ A: 1, B: 4 });
    expect(routeSequence(pool, seededRand(3))).toEqual(["A", "B", "B", "B", "B"]);
  });

  it("single-route pool: dealt straight through", () => {
    const pool = buildPool({ A: 4 });
    const ordered = buildPoolOrder(pool, seededRand(9));
    expect(ordered).toHaveLength(4);
    expect(routeSequence(pool, seededRand(9))).toEqual(["A", "A", "A", "A"]);
  });

  it("empty pool deals nothing", () => {
    expect(buildPoolOrder([])).toEqual([]);
  });

  it("randomPermutation keeps the same elements", () => {
    const arr = [1, 2, 3, 4, 5];
    const p = randomPermutation(arr);
    expect([...p].sort()).toEqual(arr);
  });
});
