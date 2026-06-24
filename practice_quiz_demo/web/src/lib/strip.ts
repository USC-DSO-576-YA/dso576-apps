import type {
  ClientQuestion,
  EvalStatus,
  ItemReveal,
  QuestionRow,
  Verdict,
} from "./types";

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

/** Question fields the student may see before committing (no keys, no rubric). */
export function toClientQuestion(
  q: Pick<
    QuestionRow,
    "id" | "type" | "prompt" | "choices" | "topic_group" | "inputs"
  >,
  placement: { order_index: number; is_homework: boolean }
): ClientQuestion {
  const isCoding = q.type === "short_answer" && q.topic_group === "python-coding";
  return {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    choices: q.type === "mcq" ? q.choices ?? [] : null,
    order_index: placement.order_index,
    is_homework: placement.is_homework,
    is_coding: isCoding,
    inputs_md: isCoding ? q.inputs ?? null : null,
  };
}

/** The committed item's reveal state (key + explanation + AI eval). */
export interface CommittedItemFields {
  selected_choice: string | null;
  is_correct: boolean | null;
  verdict: Verdict | null;
  // ai_evaluation may carry {error:true} once the fallback list is exhausted.
  ai_evaluation:
    | { verdict?: string; feedback_markdown?: string; error?: boolean }
    | null;
  ai_evaluated_at: string | null;
}

/**
 * Build the reveal payload for a COMMITTED item. `rubric` is intentionally never
 * read here. Short-answer eval_status: no evaluation yet => "pending"; a stored
 * {error:true} => "failed" (the model fallback list was exhausted); otherwise
 * "done". A failed eval exposes no ai_evaluation body to the client.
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
  let evalStatus: EvalStatus = "none";
  const ev = item.ai_evaluation;
  if (q.type === "short_answer") {
    if (!ev) evalStatus = "pending";
    else if (ev.error) evalStatus = "failed";
    else evalStatus = "done";
  }
  return {
    is_correct: q.type === "mcq" ? item.is_correct : null,
    verdict: q.type === "short_answer" ? item.verdict : null,
    correct_choice: q.type === "mcq" ? q.correct_choice ?? null : null,
    explanation: q.type === "mcq" ? q.explanation ?? null : null,
    choice_explanations: q.type === "mcq" ? q.choice_explanations ?? null : null,
    ideal_answer: q.type === "short_answer" ? q.ideal_answer ?? null : null,
    ai_evaluation:
      q.type === "short_answer" && evalStatus === "done"
        ? { verdict: ev?.verdict, feedback_markdown: ev?.feedback_markdown }
        : null,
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
