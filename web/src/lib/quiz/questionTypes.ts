import type { Choice, EvalStatus, ItemReveal } from "./types";

// The per-question-type registry (2026-07). Everything genuinely type-specific
// that lib/quiz code used to branch on with `q.type === "..."` lives here, so a
// future third question type is ONE new entry (plus UI, seed validation, and
// the DB check constraint — see docs/EXTENDING.md §"Add a quiz question type").
//
// QuestionType itself is derived from the registry keys below; the DB mirror is
// the check constraint in db/schema.sql (`questions.type`), pinned by
// questionTypes.test.ts. Do NOT add speculative capabilities: a spec field
// exists only because the two real types exercise it today.

/** The two attempt_items answer columns. Each type owns exactly one. */
export interface AnswerFields {
  answer_text: string | null;
  selected_choice: string | null;
}

/** Raw draft-save request body (POST /api/quiz/response). */
export interface DraftBody {
  answer_text?: string | null;
  selected_choice?: string | null;
}

export type ParsedDraft =
  | { ok: true; fields: AnswerFields }
  | { ok: false; error: "bad_choice" };

/** Question columns a type's reveal may read — reveal-only tier, NEVER rubric. */
export interface RevealSource {
  correct_choice: string | null;
  explanation: string | null;
  choice_explanations: Record<string, string> | null;
  ideal_answer: string | null;
}

/** Committed-item state a type's reveal may read. */
export interface CommittedAnswerState {
  is_correct: boolean | null;
  ai_evaluation: { feedback_markdown?: string; error?: boolean } | null;
}

export interface QuestionTypeSpec {
  /** Human heading for downloads/exports (e.g. "Multiple choice"). */
  label: string;
  /** Which attempt_items column carries this type's answer. */
  answerField: keyof AnswerFields;
  /**
   * Graded synchronously at commit: returns is_correct from the stored answer.
   * Absent = the type has no server-computed correctness at commit time.
   */
  gradeAtCommit?: (q: { correct_choice: string | null }, item: AnswerFields) => boolean;
  /**
   * Runs the async LLM evaluation pipeline after commit (evaluateItem, the
   * GET /api/quiz/evaluation poll + retries, admin force re-eval).
   */
  asyncEval: boolean;
  /**
   * Commit gate: is the item answered? MUST stay in sync with
   * scripts/answered.py (is_answered) — the offline pipeline's definition.
   */
  hasAnswer(item: AnswerFields): boolean;
  /** Validate + normalize a draft-save body into the stored answer columns. */
  parseDraft(body: DraftBody, q: { choices: { id: string }[] | null }): ParsedDraft;
  /** Pre-commit shaping: the choices list a student may see (null = none). */
  clientChoices(choices: Choice[] | null): Choice[] | null;
  /** Pre-commit shaping: does this question render the Python code editor? */
  isCoding(topicGroup: string): boolean;
  /**
   * Pre-commit shaping: minimum answer length before commit (0 = no minimum).
   * Only the derived NUMBER reaches the client — never the ideal answer.
   */
  minAnswerChars(idealAnswer: string | null): number;
  /** Pool display ordering rank (selection.ts): lower ranks sort first. */
  displayRank(topicGroup: string): number;
  /**
   * Post-commit reveal: the type-specific reveal fields, merged over an
   * all-null base by strip.ts buildReveal(). The rubric is not reachable from
   * here (RevealSource has no such field) — keep it that way.
   */
  reveal(
    q: RevealSource,
    item: CommittedAnswerState,
    evalStatus: EvalStatus
  ): Partial<ItemReveal>;
}

const MCQ: QuestionTypeSpec = {
  label: "Multiple choice",
  answerField: "selected_choice",
  gradeAtCommit: (q, item) => item.selected_choice === q.correct_choice,
  asyncEval: false,
  hasAnswer: (item) => !!item.selected_choice,
  parseDraft: (body, q) => {
    const c =
      typeof body.selected_choice === "string" ? body.selected_choice.trim() : "";
    if (c.length === 0) {
      return { ok: true, fields: { answer_text: null, selected_choice: null } };
    }
    const valid = (q.choices ?? []).some((ch) => ch.id === c);
    if (!valid) return { ok: false, error: "bad_choice" };
    return { ok: true, fields: { answer_text: null, selected_choice: c } };
  },
  clientChoices: (choices) => choices ?? [],
  isCoding: () => false,
  minAnswerChars: () => 0,
  displayRank: () => 0, // MCQs first
  reveal: (q, item) => ({
    is_correct: item.is_correct,
    correct_choice: q.correct_choice ?? null,
    explanation: q.explanation ?? null,
    choice_explanations: q.choice_explanations ?? null,
  }),
};

const SHORT_ANSWER: QuestionTypeSpec = {
  label: "Short answer",
  answerField: "answer_text",
  asyncEval: true,
  hasAnswer: (item) => !!(item.answer_text && item.answer_text.trim().length > 0),
  parseDraft: (body) => {
    const t = typeof body.answer_text === "string" ? body.answer_text : "";
    return {
      ok: true,
      fields: { answer_text: t.trim().length >= 1 ? t : null, selected_choice: null },
    };
  },
  clientChoices: () => null,
  isCoding: (topicGroup) => topicGroup === "python-coding",
  minAnswerChars: (idealAnswer) => {
    if (typeof idealAnswer === "string" && idealAnswer.length > 0) {
      return Math.min(300, Math.max(40, Math.round(idealAnswer.length * 0.2)));
    }
    return 40;
  },
  displayRank: (topicGroup) => (topicGroup === "python-coding" ? 2 : 1), // coding last
  reveal: (q, item, evalStatus) => ({
    ideal_answer: q.ideal_answer ?? null,
    // A failed eval exposes NO body — error diagnostics never leave the server.
    ai_evaluation:
      evalStatus === "done"
        ? { feedback_markdown: item.ai_evaluation?.feedback_markdown }
        : null,
  }),
};

/** ONE entry per question type. Keys define the QuestionType union. */
export const QUESTION_TYPES = {
  short_answer: SHORT_ANSWER,
  mcq: MCQ,
} satisfies Record<string, QuestionTypeSpec>;

export type QuestionType = keyof typeof QUESTION_TYPES;

/** All known type ids (sorted, for stable assertions/validation). */
export const QUESTION_TYPE_IDS = Object.keys(QUESTION_TYPES).sort() as QuestionType[];

/** Narrowing guard for DB strings (the check constraint should make this moot). */
export function isQuestionType(t: string): t is QuestionType {
  return Object.prototype.hasOwnProperty.call(QUESTION_TYPES, t);
}

/** Look up a spec from an untrusted DB string; throws on an unknown type. */
export function questionTypeSpec(t: string): QuestionTypeSpec {
  if (!isQuestionType(t)) throw new Error(`unknown question type "${t}"`);
  return QUESTION_TYPES[t];
}
