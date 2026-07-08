// Shared domain types (v2). Reveal-only and never-client fields are NOT part of
// the pre-commit ClientQuestion type; they appear only inside ItemReveal, which
// the server attaches once an item is committed (see strip.ts).

// Derived from the questionTypes.ts registry keys — adding a question type is
// one registry entry, and this union follows. (Type-only import: no runtime
// cycle; this file emits no code.)
import type { QuestionType } from "./questionTypes";
export type { QuestionType };
export type Verdict = "correct" | "partial" | "incorrect";

export interface Choice {
  id: string;
  text: string;
}

/** A blueprint slot. The blueprint array IS the graded "homework" set. */
export interface BlueprintSlot {
  slot: number;
  type: QuestionType;
  topic_group: string;
  difficulty: number;
}

/** Full question row as stored in Postgres (includes reveal-only + rubric). */
export interface QuestionRow {
  id: string;
  module_id: string;
  type: QuestionType;
  prompt: string;
  source: string;
  choices: Choice[] | null;
  // reveal-only — shown ONLY after the item is committed (see strip.ts):
  correct_choice: string | null;
  explanation: string | null;
  choice_explanations: Record<string, string> | null;
  ideal_answer: string | null;
  // NEVER sent to the client at all:
  rubric: string | null;
  topic: string | null;
  topic_group: string;
  difficulty: number;
  inputs: string | null;
}

/** Minimal question metadata needed to run stratified selection. */
export interface QuestionMeta {
  id: string;
  type: QuestionType;
  topic_group: string;
  difficulty: number;
}

/** What a student may see BEFORE committing: NO keys, NO rubric, NO ideal answer. */
export interface ClientQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  choices: Choice[] | null; // MCQ options (no correct flag)
  order_index: number;
  is_homework: boolean; // order_index < required_count
  // True for R2 short-answer coding problems (topic_group "python-coding"): the
  // UI shows a Python code editor instead of a plain textarea. Derived server-side.
  is_coding: boolean;
  // Copyable input data for coding questions, as raw Markdown. Null otherwise.
  inputs_md: string | null;
  // Minimum answer length the student must type before committing. Derived from
  // the (never-exposed) ideal answer length; mcq is 0. Only the NUMBER is sent.
  min_answer_chars: number;
}

/** Short-answer AI evaluation lifecycle, surfaced to the client. */
export type EvalStatus = "none" | "pending" | "done" | "failed";

/** What the server attaches to a COMMITTED item (the reveal). */
export interface ItemReveal {
  is_correct: boolean | null; // MCQ
  correct_choice: string | null; // MCQ
  explanation: string | null; // MCQ
  choice_explanations: Record<string, string> | null; // MCQ
  ideal_answer: string | null; // short_answer model answer
  // Short-answer AI feedback (plain text, no grade). May be absent until graded.
  ai_evaluation: { feedback_markdown?: string } | null;
  eval_status: EvalStatus;
}

/** One question + the student's draft/committed state, as sent to the client. */
export interface ClientItem {
  question: ClientQuestion;
  answer_text: string | null;
  selected_choice: string | null;
  is_committed: boolean;
  reveal: ItemReveal | null; // present iff is_committed
}

export interface ClientModule {
  slug: string;
  label: string;
  description: string | null;
  quiz_number: number;
  required_count: number;
}

/** Full client-safe state for an attempt (GET /api/attempt). */
export interface AttemptState {
  student_name: string;
  section_id: string | null;
  module: ClientModule;
  items: ClientItem[];
  homework_committed: number; // committed among the first required_count
  pool_committed: number; // committed across the whole pool
  pool_size: number;
}
