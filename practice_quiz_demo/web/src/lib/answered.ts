import type { ClientResponse } from "./types";
import type { QuestionType } from "./types";

// The single definition of "answered" used EVERYWHERE (progress indicator,
// submit gate, admin completion, grading parity). PRD §5:
//   short_answer -> trim(answer_text).length >= 1
//   mcq          -> a selected_choice is present
//
// The UI may warn on very short short-answers (< ~10 chars) but still counts
// them as answered.

export const SHORT_ANSWER_WARN_THRESHOLD = 10;

export function isAnswered(
  type: QuestionType,
  resp: { answer_text?: string | null; selected_choice?: string | null } | null | undefined
): boolean {
  if (!resp) return false;
  if (type === "mcq") {
    return typeof resp.selected_choice === "string" && resp.selected_choice.length > 0;
  }
  return typeof resp.answer_text === "string" && resp.answer_text.trim().length >= 1;
}

/** Count answered graded questions given the question types and responses. */
export function countAnswered(
  graded: { question_id: string; type: QuestionType }[],
  responsesByQuestion: Map<string, ClientResponse>
): number {
  let n = 0;
  for (const q of graded) {
    if (isAnswered(q.type, responsesByQuestion.get(q.question_id))) n++;
  }
  return n;
}
