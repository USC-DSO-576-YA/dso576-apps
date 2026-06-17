import type { ClientQuestion, QuestionRow } from "./types";

// The instructor-field-stripping boundary (PRD §4, §16). NOTHING that reaches
// the client may contain ideal_answer, rubric, correct_choice, or explanation.
// This is the ONLY place questions are converted for client/download use, so the
// stripping is centralised and testable.

export const INSTRUCTOR_ONLY_FIELDS = [
  "ideal_answer",
  "rubric",
  "correct_choice",
  "explanation",
] as const;

/**
 * Convert a full question row + its persisted attempt placement into the
 * client-safe shape. MCQ choices are passed through verbatim (order preserved)
 * but carry NO correctness marker.
 */
export function toClientQuestion(
  q: Pick<QuestionRow, "id" | "type" | "prompt" | "choices" | "topic_group"> & {
    inputs?: string | null;
  },
  placement: { slot_index: number | null; order_index: number; is_practice: boolean }
): ClientQuestion {
  const isCoding = q.type === "short_answer" && q.topic_group === "python-coding";
  return {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    choices: q.type === "mcq" ? q.choices ?? [] : null,
    slot_index: placement.slot_index,
    order_index: placement.order_index,
    is_practice: placement.is_practice,
    is_coding: isCoding,
    inputs_md: isCoding ? q.inputs ?? null : null,
  };
}

/**
 * Defensive guard: assert an outbound payload contains none of the
 * instructor-only fields, at any depth. Throws if a leak is detected. Used by
 * route handlers right before responding (cheap insurance against regressions).
 */
export function assertNoInstructorFields(payload: unknown): void {
  const seen = new Set<unknown>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object") return;
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if ((INSTRUCTOR_ONLY_FIELDS as readonly string[]).includes(k)) {
        throw new Error(`Instructor-only field "${k}" leaked into client payload`);
      }
      walk(val);
    }
  };
  walk(payload);
}
