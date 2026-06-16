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
