import { describe, it, expect } from "vitest";
import { selectQuestions, randomPermutation, buildPoolOrder } from "./selection";
import type { Draw, QuestionMeta } from "./types";

// Route-draw selection invariants (parts-model plan §7): per-route counts with
// NO widening, homework-first pool order, route-grouped display, determinism
// only by persistence (so every random run must satisfy the same structure).

const draws: Draw[] = [
  { route: "B", count: 1 },
  { route: "A", count: 2 },
  { route: "C", count: 2 },
];
const REQUIRED = draws.reduce((n, d) => n + d.count, 0);

/** Pool with `perRoute` questions in each drawn route + a practice-only route
 *  (zero draws — legal per §7) the homework picks must never touch. */
function buildPool(perRoute = 4): QuestionMeta[] {
  const pool: QuestionMeta[] = [];
  let n = 0;
  for (const route of ["A", "B", "C"]) {
    for (let i = 0; i < perRoute; i++) {
      pool.push({ id: `Q${String(n++).padStart(4, "0")}`, route });
    }
  }
  for (let i = 0; i < 3; i++) {
    pool.push({ id: `P${String(i).padStart(4, "0")}`, route: "Z" }); // practice-only
  }
  return pool;
}

describe("selectQuestions: per-route draws, no widening", () => {
  const pool = buildPool();
  const byId = new Map(pool.map((q) => [q.id, q]));

  it("every random run picks exactly the drawn count per route, no dups", () => {
    for (let run = 0; run < 300; run++) {
      const picks = selectQuestions(draws, pool);
      expect(picks).toHaveLength(REQUIRED);
      expect(new Set(picks).size).toBe(picks.length);
      const routeCounts: Record<string, number> = {};
      for (const id of picks) {
        const q = byId.get(id)!;
        routeCounts[q.route] = (routeCounts[q.route] ?? 0) + 1;
      }
      expect(routeCounts).toEqual({ A: 2, B: 1, C: 2 });
    }
  });

  it("never picks from a route with zero draws (practice-only routes)", () => {
    for (let run = 0; run < 50; run++) {
      const picks = selectQuestions(draws, pool);
      expect(picks.every((id) => byId.get(id)!.route !== "Z")).toBe(true);
    }
  });

  it("a draw wanting 2 from a route yields 2 DISTINCT questions", () => {
    for (let run = 0; run < 50; run++) {
      const picks = selectQuestions(draws, pool).map((id) => byId.get(id)!);
      const aPicks = picks.filter((q) => q.route === "A").map((q) => q.id);
      expect(new Set(aPicks).size).toBe(2);
    }
  });

  it("throws when a route draw is unsatisfiable — NO widening to other routes", () => {
    const sparse: QuestionMeta[] = [
      { id: "X1", route: "A" }, // A wants 2, has 1
      { id: "X2", route: "B" },
      { id: "X3", route: "C" },
      { id: "X4", route: "C" },
      { id: "X5", route: "Z" }, // plenty elsewhere must NOT satisfy A
    ];
    expect(() => selectQuestions(draws, sparse)).toThrow(/route "A"/);
  });

  it("randomPermutation keeps the same elements", () => {
    const arr = [1, 2, 3, 4, 5];
    const p = randomPermutation(arr);
    expect(p.sort()).toEqual(arr);
  });
});

describe("buildPoolOrder: full-pool, homework-first, route-grouped", () => {
  const pool = buildPool(4);
  const byId = new Map(pool.map((q) => [q.id, q]));

  it("orders the entire pool, homework first, no dups, contiguous indices", () => {
    const ordered = buildPoolOrder(draws, pool);
    // The whole pool is persisted (homework + the rest), each question once.
    expect(ordered).toHaveLength(pool.length);
    expect(new Set(ordered.map((o) => o.question_id)).size).toBe(pool.length);
    expect(ordered.map((o) => o.order_index)).toEqual(ordered.map((_, i) => i));

    const homework = ordered.filter((o) => o.is_homework);
    expect(homework).toHaveLength(REQUIRED); // == required_count
    // is_homework is purely positional.
    expect(homework.every((o) => o.order_index < REQUIRED)).toBe(true);
    expect(
      ordered.filter((o) => !o.is_homework).every((o) => o.order_index >= REQUIRED)
    ).toBe(true);
  });

  it("the homework block satisfies the draws (delegates to selectQuestions)", () => {
    const homework = buildPoolOrder(draws, pool)
      .filter((o) => o.is_homework)
      .map((o) => byId.get(o.question_id)!);
    const routeCounts: Record<string, number> = {};
    for (const q of homework) routeCounts[q.route] = (routeCounts[q.route] ?? 0) + 1;
    expect(routeCounts).toEqual({ A: 2, B: 1, C: 2 });
  });

  it("display order is route-grouped ascending within homework AND within the rest", () => {
    for (let run = 0; run < 25; run++) {
      const ordered = buildPoolOrder(draws, pool);
      const routesOf = (items: typeof ordered) =>
        items.map((o) => byId.get(o.question_id)!.route);
      const homework = routesOf(ordered.filter((o) => o.is_homework));
      const rest = routesOf(ordered.filter((o) => !o.is_homework));
      expect([...homework].sort()).toEqual(homework); // A…A B C…C
      expect([...rest].sort()).toEqual(rest); // …ends with the practice-only Z
      expect(rest[rest.length - 1]).toBe("Z");
    }
  });
});
