import type { QuestionMeta } from "./types";

// Route-rotation dealer (sample-quizzes plan — development/shared/
// SAMPLE_QUIZZES_PLAN.md, "Pool ordering"). This module is PURE: given the
// module's full question pool it returns the persisted order. Stability
// across reloads comes from persisting the result in attempt_items, NOT from
// a seeded RNG — so plain Math.random is fine here. The DB wrapper that
// persists the result lives in lib/quiz/attempt.ts.
//
// The former Draw-based selection (`selectQuestions` + a "homework-first"
// route-grouped tail) is RETIRED: samples chunk this ONE persisted order,
// draws now only size a sample (S = Σ counts) for the seeder's
// satisfiability checks, and is_homework is derived at read time
// (order_index < R via lib/quiz/samples.ts), never stored.

/** Fisher-Yates shuffle returning a new array (per-student within-route order). */
export function randomPermutation<T>(arr: T[], rand: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface OrderedItem {
  question_id: string;
  order_index: number;
}

/**
 * Persisted ordering: the FULL module pool, dealt by route rotation. Group
 * the pool by route and shuffle WITHIN each route (per-student variety);
 * then deal one question per route per pass — routes ascending by route id,
 * skipping exhausted routes — until the pool is empty.
 *
 * Properties (plan, "Pool ordering"): consecutive samples rotate through the
 * route families; ALL students share the same ROUTE sequence
 * (equivalent-per-student) with per-student choice within routes; and every
 * position is filled from the homework-eligible (= entire) pool, so
 * position-based is_homework is sound.
 */
export function buildPoolOrder(
  pool: QuestionMeta[],
  rand: () => number = Math.random
): OrderedItem[] {
  const buckets = new Map<string, QuestionMeta[]>();
  for (const q of pool) {
    const bucket = buckets.get(q.route);
    if (bucket) bucket.push(q);
    else buckets.set(q.route, [q]);
  }
  const routes = [...buckets.keys()].sort();
  const queues = routes.map((r) => randomPermutation(buckets.get(r)!, rand));
  const cursors = queues.map(() => 0);

  const out: OrderedItem[] = [];
  while (out.length < pool.length) {
    for (let r = 0; r < queues.length; r++) {
      if (cursors[r] < queues[r].length) {
        out.push({
          question_id: queues[r][cursors[r]++].id,
          order_index: out.length,
        });
      }
    }
  }
  return out;
}
