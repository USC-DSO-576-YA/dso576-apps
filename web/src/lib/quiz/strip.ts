import { QUESTION_TYPES, type QuestionTypeSpec } from "./questionTypes";
import type { ClientQuestion, EvalStatus, ItemReveal, QuestionRow } from "./types";

// The instructor-field boundary (v2). Two tiers:
//   * NEVER_CLIENT — must NEVER reach the browser in any payload (the grading
//     rubric). assertNoNeverClient() hard-fails if one leaks.
//   * REVEAL_ONLY — hidden BEFORE commit, but legitimately returned AFTER a
//     student commits an item (the answer reveal). Carried only inside ItemReveal.
// toClientQuestion() (pre-commit) strips BOTH tiers. buildReveal() adds the
// REVEAL_ONLY fields back for a committed item.

export const NEVER_CLIENT = ["rubric"] as const;
export const REVEAL_ONLY = [
  "correct_choice",
  "explanation",
  "ideal_answer",
  "choice_explanations",
] as const;

/** Question fields the student may see before committing (no keys, no rubric).
 *  Type-specific shaping (choices, coding editor, min length) is data-driven
 *  from the questionTypes.ts registry — a new type needs no edit here. */
export function toClientQuestion(
  q: Pick<
    QuestionRow,
    "id" | "type" | "prompt" | "choices" | "topic_group" | "inputs" | "ideal_answer"
  >,
  placement: { order_index: number; is_homework: boolean }
): ClientQuestion {
  const spec = QUESTION_TYPES[q.type];
  const isCoding = spec.isCoding(q.topic_group);
  return {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    choices: spec.clientChoices(q.choices),
    order_index: placement.order_index,
    is_homework: placement.is_homework,
    is_coding: isCoding,
    inputs_md: isCoding ? q.inputs ?? null : null,
    // NOTE: derived number only — ideal_answer itself is never put on the client.
    min_answer_chars: spec.minAnswerChars(q.ideal_answer ?? null),
  };
}

/** The committed item's reveal state (key + explanation + AI eval). */
export interface CommittedItemFields {
  selected_choice: string | null;
  is_correct: boolean | null;
  // A failed eval is stored as {error:true, message?, at?, attempts?} (older
  // rows: bare {error:true}). The diagnostic fields are SERVER-ONLY — the
  // reveal maps any error marker to eval_status "failed" and drops the body.
  // prompt_version (grading-prompt provenance, see llm.ts promptVersion) is
  // stored on successes AND failures and is likewise SERVER-ONLY: the reveal
  // rebuilds the payload with feedback_markdown alone.
  ai_evaluation: {
    feedback_markdown?: string;
    prompt_version?: string;
    error?: boolean;
    message?: string;
    at?: string;
    attempts?: number;
  } | null;
  ai_evaluated_at: string | null;
}

/** Async-eval lifecycle, generic over the registry's asyncEval flag: types
 *  without async eval are always "none"; for the rest, no evaluation yet =>
 *  "pending", a stored error marker => "failed" (fallback list exhausted),
 *  otherwise "done". */
function evalStatusOf(
  spec: QuestionTypeSpec,
  ev: CommittedItemFields["ai_evaluation"]
): EvalStatus {
  if (!spec.asyncEval) return "none";
  if (!ev) return "pending";
  if (ev.error) return "failed";
  return "done";
}

/**
 * Build the reveal payload for a COMMITTED item. `rubric` is intentionally never
 * read here (the registry's RevealSource cannot even name it). Type-specific
 * reveal fields come from the questionTypes.ts registry, merged over an all-null
 * base — a new type needs no edit here. A failed eval exposes NO ai_evaluation
 * body to the client — the stored message/at/attempts diagnostics never leave
 * the server.
 */
export function buildReveal(
  q: Pick<
    QuestionRow,
    | "type"
    | "correct_choice"
    | "explanation"
    | "choice_explanations"
    | "ideal_answer"
  >,
  item: CommittedItemFields
): ItemReveal {
  const spec = QUESTION_TYPES[q.type];
  const evalStatus = evalStatusOf(spec, item.ai_evaluation);
  return {
    is_correct: null,
    correct_choice: null,
    explanation: null,
    choice_explanations: null,
    ideal_answer: null,
    ai_evaluation: null,
    ...spec.reveal(q, item, evalStatus),
    eval_status: evalStatus,
  };
}

/**
 * Defensive guard: assert an outbound payload contains none of the NEVER_CLIENT
 * fields (the rubric), at any depth. Throws if a leak is detected. Reveal-only
 * fields are allowed (committed items legitimately carry them).
 */
export function assertNoNeverClient(payload: unknown): void {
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
      if ((NEVER_CLIENT as readonly string[]).includes(k)) {
        throw new Error(`NEVER_CLIENT field "${k}" leaked into client payload`);
      }
      walk(val);
    }
  };
  walk(payload);
}
