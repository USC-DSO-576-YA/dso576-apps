import { QUESTION_TYPES } from "./questionTypes";
import type { BlueprintSlot, QuestionMeta } from "./types";

// Stratified, equivalent-per-student selection (PRD §7). This module is PURE:
// given a blueprint and a candidate pool it returns the picks. Stability across
// reloads comes from persisting these picks in attempt_questions, NOT from a
// seeded RNG — so plain Math.random is fine here. The DB wrapper that persists
// the result lives in lib/attempt.ts.

export interface SelectionPick {
  question_id: string;
  slot_index: number;
}

const byId = (a: QuestionMeta, b: QuestionMeta) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function candidatesFor(
  pool: QuestionMeta[],
  type: string,
  topicGroup: string,
  difficulty: number,
  chosen: Set<string>
): QuestionMeta[] {
  return pool
    .filter(
      (q) =>
        q.type === type &&
        q.topic_group === topicGroup &&
        q.difficulty === difficulty &&
        !chosen.has(q.id)
    )
    .sort(byId); // deterministic candidate set before the random pick
}

/**
 * Choose exactly one question per blueprint slot, never repeating a question
 * within the attempt. If a slot's exact stratum is exhausted, widen difficulty
 * within the same topic_group (+/-1 then +/-2) and record a warning. The §6
 * validator is meant to make widening never happen in practice.
 */
export function selectQuestions(
  blueprint: BlueprintSlot[],
  pool: QuestionMeta[],
  rand: () => number = Math.random,
  onWarn: (msg: string) => void = () => {}
): SelectionPick[] {
  const chosen = new Set<string>();
  const picks: SelectionPick[] = [];

  const slots = [...blueprint].sort((a, b) => a.slot - b.slot);
  for (const slot of slots) {
    let candidates = candidatesFor(
      pool,
      slot.type,
      slot.topic_group,
      slot.difficulty,
      chosen
    );

    if (candidates.length === 0) {
      for (const delta of [1, -1, 2, -2]) {
        candidates = candidatesFor(
          pool,
          slot.type,
          slot.topic_group,
          slot.difficulty + delta,
          chosen
        );
        if (candidates.length > 0) {
          onWarn(
            `slot ${slot.slot}: stratum (${slot.type}, ${slot.topic_group}, d${slot.difficulty}) empty; widened to d${slot.difficulty + delta}`
          );
          break;
        }
      }
    }

    if (candidates.length === 0) {
      throw new Error(
        `No candidate question for slot ${slot.slot} (${slot.type}, ${slot.topic_group}, d${slot.difficulty})`
      );
    }

    const pick = candidates[Math.floor(rand() * candidates.length)];
    chosen.add(pick.id);
    picks.push({ question_id: pick.id, slot_index: slot.slot });
  }

  return picks;
}

/** Fisher-Yates shuffle returning a new array (used for display order). */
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
  is_homework: boolean;
}

// Display ordering within a phase: ranks come from the questionTypes.ts
// registry (MCQ 0 first, then R1 short-answer 1, R2 coding problems 2 last).
// Shuffled WITHIN each rank for per-student variety.
function categoryRank(m: QuestionMeta | undefined): number {
  if (!m) return 0;
  return QUESTION_TYPES[m.type].displayRank(m.topic_group);
}

function orderByCategory(metas: QuestionMeta[], rand: () => number): QuestionMeta[] {
  return randomPermutation(metas, rand).sort(
    (a, b) => categoryRank(a) - categoryRank(b)
  );
}

/**
 * Persisted v2 ordering: the FULL module pool, homework-first. The blueprint
 * picks (the required_count "homework" set) get order_index 0..R-1; the
 * remaining bank questions are appended in shuffled, category-grouped order.
 * `is_homework` is purely a function of position (order_index < required_count),
 * so it never needs to be stored. PURE — stability comes from persisting this.
 */
export function buildPoolOrder(
  blueprint: BlueprintSlot[],
  pool: QuestionMeta[],
  rand: () => number = Math.random,
  onWarn: (msg: string) => void = () => {}
): OrderedItem[] {
  const metaById = new Map(pool.map((q) => [q.id, q]));
  const picks = selectQuestions(blueprint, pool, rand, onWarn);
  const homeworkIds = new Set(picks.map((p) => p.question_id));
  const required = picks.length;

  const homeworkMetas = picks
    .map((p) => metaById.get(p.question_id))
    .filter((m): m is QuestionMeta => !!m);
  const restMetas = pool.filter((q) => !homeworkIds.has(q.id));

  const ordered = [
    ...orderByCategory(homeworkMetas, rand),
    ...orderByCategory(restMetas, rand),
  ];

  return ordered.map((m, i) => ({
    question_id: m.id,
    order_index: i,
    is_homework: i < required,
  }));
}
