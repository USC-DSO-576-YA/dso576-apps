import type {
  ClientQuestion,
  EvalStatus,
  ItemReveal,
  QuestionRow,
  QuestionType,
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

/**
 * Per-question minimum answer length. mcq needs none; short answer scales with
 * the (never-exposed) ideal answer — only this NUMBER ever reaches the client.
 */
function minAnswerChars(type: QuestionType, idealAnswer: string | null): number {
  if (type !== "short_answer") return 0;
  if (typeof idealAnswer === "string" && idealAnswer.length > 0) {
    return Math.min(300, Math.max(40, Math.round(idealAnswer.length * 0.2)));
  }
  return 40;
}

/** Question fields the student may see before committing (no keys, no rubric). */
export function toClientQuestion(
  q: Pick<
    QuestionRow,
    "id" | "type" | "prompt" | "choices" | "topic_group" | "inputs" | "ideal_answer"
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
    // NOTE: derived number only — ideal_answer itself is never put on the client.
    min_answer_chars: minAnswerChars(q.type, q.ideal_answer ?? null),
  };
}

/** The committed item's reveal state (key + explanation + AI eval). */
export interface CommittedItemFields {
  selected_choice: string | null;
  is_correct: boolean | null;
  // A failed eval is stored as {error:true, message?, at?, attempts?} (older
  // rows: bare {error:true}). The diagnostic fields are SERVER-ONLY — the
  // reveal maps any error marker to eval_status "failed" and drops the body.
  ai_evaluation: {
    feedback_markdown?: string;
    error?: boolean;
    message?: string;
    at?: string;
    attempts?: number;
  } | null;
  ai_evaluated_at: string | null;
}

/**
 * Build the reveal payload for a COMMITTED item. `rubric` is intentionally never
 * read here. Short-answer eval_status: no evaluation yet => "pending"; a stored
 * error marker => "failed" (the model fallback list was exhausted); otherwise
 * "done". A failed eval exposes NO ai_evaluation body to the client — the
 * stored message/at/attempts diagnostics never leave the server.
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
    correct_choice: q.type === "mcq" ? q.correct_choice ?? null : null,
    explanation: q.type === "mcq" ? q.explanation ?? null : null,
    choice_explanations: q.type === "mcq" ? q.choice_explanations ?? null : null,
    ideal_answer: q.type === "short_answer" ? q.ideal_answer ?? null : null,
    ai_evaluation:
      q.type === "short_answer" && evalStatus === "done"
        ? { feedback_markdown: ev?.feedback_markdown }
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
