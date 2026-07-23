import type { Draw, QuestionMeta } from "./types";

// Route-draw, equivalent-per-student selection (parts-model plan §7). This
// module is PURE: given the module's draws and a candidate pool it returns the
// picks. Stability across reloads comes from persisting these picks in
// attempt_items, NOT from a seeded RNG — so plain Math.random is fine here.
// The DB wrapper that persists the result lives in lib/quiz/attempt.ts.

const byId = (a: QuestionMeta, b: QuestionMeta) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

const byRoute = (a: Draw, b: Draw) =>
  a.route < b.route ? -1 : a.route > b.route ? 1 : 0;

/** Fisher-Yates shuffle returning a new array (used for display order). */
export function randomPermutation<T>(arr: T[], rand: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Choose exactly `count` distinct questions per draw route, never repeating a
 * question. NO widening: the seeder guarantees satisfiability (draws ≤ bank
 * per route), so an unsatisfiable draw here is a data bug — throw loudly
 * rather than silently substitute another route's question.
 */
export function selectQuestions(
  draws: Draw[],
  pool: QuestionMeta[],
  rand: () => number = Math.random
): string[] {
  const picks: string[] = [];
  for (const draw of [...draws].sort(byRoute)) {
    // Deterministic candidate set before the random picks.
    const candidates = pool.filter((q) => q.route === draw.route).sort(byId);
    if (candidates.length < draw.count) {
      throw new Error(
        `route "${draw.route}" draw wants ${draw.count} question(s) but the pool has ${candidates.length}`
      );
    }
    for (let n = 0; n < draw.count; n++) {
      const i = Math.floor(rand() * candidates.length);
      picks.push(candidates[i].id);
      candidates.splice(i, 1);
    }
  }
  return picks;
}

export interface OrderedItem {
  question_id: string;
  order_index: number;
  is_homework: boolean;
}

// Display ordering within a phase: group by route (sorted ascending — the
// bank's A, B, … progression), shuffled WITHIN each route for per-student
// variety. Route section headers come from modules.route_labels.
function orderByRoute(metas: QuestionMeta[], rand: () => number): QuestionMeta[] {
  return randomPermutation(metas, rand).sort((a, b) =>
    a.route < b.route ? -1 : a.route > b.route ? 1 : 0
  );
}

/**
 * Persisted ordering: the FULL module pool, homework-first. The draw picks
 * (the required_count "homework" set) get order_index 0..R-1; the remaining
 * bank questions are appended in shuffled, route-grouped order (practice
 * more). `is_homework` is purely a function of position
 * (order_index < required_count), so it never needs to be stored. PURE —
 * stability comes from persisting this.
 */
export function buildPoolOrder(
  draws: Draw[],
  pool: QuestionMeta[],
  rand: () => number = Math.random
): OrderedItem[] {
  const metaById = new Map(pool.map((q) => [q.id, q]));
  const picks = selectQuestions(draws, pool, rand);
  const homeworkIds = new Set(picks);
  const required = picks.length;

  const homeworkMetas = picks
    .map((id) => metaById.get(id))
    .filter((m): m is QuestionMeta => !!m);
  const restMetas = pool.filter((q) => !homeworkIds.has(q.id));

  const ordered = [
    ...orderByRoute(homeworkMetas, rand),
    ...orderByRoute(restMetas, rand),
  ];

  return ordered.map((m, i) => ({
    question_id: m.id,
    order_index: i,
    is_homework: i < required,
  }));
}
