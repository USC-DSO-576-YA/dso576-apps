// Shared domain types. Instructor-only fields are intentionally NOT part of any
// client-bound type (see strip.ts and the ClientQuestion type below).

export type QuestionType = "short_answer" | "mcq";

export interface Choice {
  id: string;
  text: string;
}

/** A blueprint slot (PRD §7). The blueprint array IS the graded quiz. */
export interface BlueprintSlot {
  slot: number;
  type: QuestionType;
  topic_group: string;
  difficulty: number;
}

/** Full question row as stored in Postgres (includes instructor-only fields). */
export interface QuestionRow {
  id: string;
  module_id: string;
  type: QuestionType;
  prompt: string;
  source: string;
  choices: Choice[] | null;
  // instructor-only — keep in sync with INSTRUCTOR_ONLY_FIELDS in strip.ts
  correct_choice: string | null; // instructor-only
  explanation: string | null; // instructor-only
  ideal_answer: string | null; // instructor-only
  rubric: string | null; // instructor-only
  topic: string | null;
  topic_group: string;
  difficulty: number;
}

/** Minimal question metadata needed to run stratified selection. */
export interface QuestionMeta {
  id: string;
  type: QuestionType;
  topic_group: string;
  difficulty: number;
}

/** What a student is allowed to see: NO keys, NO rubric, NO ideal answer. */
export interface ClientQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  choices: Choice[] | null; // MCQ options (no correct flag)
  slot_index: number | null;
  order_index: number;
  is_practice: boolean;
  // True for R2 short-answer coding problems (topic_group "python-coding"): the
  // UI shows a Python code editor instead of a plain textarea. Derived
  // server-side; not instructor-only.
  is_coding: boolean;
  // Copyable input data (tables / dicts / lists) for coding questions, as raw
  // Markdown. Null for non-coding questions. NOT instructor-only.
  inputs_md: string | null;
}

export interface ClientResponse {
  question_id: string;
  answer_text: string | null;
  selected_choice: string | null;
}

export interface ModuleTiming {
  slug: string;
  label: string;
  required_count: number;
  open_at: string | null;
  due_at: string | null;
}
