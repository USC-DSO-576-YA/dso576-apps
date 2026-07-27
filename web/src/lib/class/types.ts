// Shared domain types for the in-class (live question) area. Ported from
// in_class_work_app/web/src/lib/types.ts; SubmissionRow is rebuilt on the NEW
// icw_submissions shape (identity = account_id FK → students; the legacy
// name_key/identity_key/cohort/email columns are gone — plan §5a).

export interface Choice {
  id: string;
  text: string;
}

// One field of a question. `text` => a textarea; `mcq` => radio choices;
// `code` => the shared paste-blocked Python editor (CodeAnswer) — stored and
// tallied exactly like text (a string; non-empty = answered).
// Box size hint for a text field: "short" ≈ one line, "long" ≈ a paragraph.
// Unset renders the default medium height. Code editors auto-grow (no size).
export type FieldSize = "short" | "long";

export interface QuestionField {
  id: string;
  type: "text" | "mcq" | "code";
  label: string;
  required?: boolean;
  size?: FieldSize; // text only
  choices?: Choice[]; // mcq only
  correct_choice?: string; // mcq only, INSTRUCTOR-ONLY (stripped before client)
}

// Client-safe field (no correct_choice).
export interface ClientField {
  id: string;
  type: "text" | "mcq" | "code";
  label: string;
  required: boolean;
  size: FieldSize | null; // text only
  choices: Choice[] | null;
}

// A question as authored / stored (DB row shape, camelCase-free to match SQL).
export interface QuestionRow {
  id: string;
  slug: string;
  title: string;
  prompt: string;
  inputs: string | null;
  fields: QuestionField[];
  default_minutes: number;
  sort_order: number;
  archived: boolean;
  created_at?: string;
  updated_at?: string;
}

// The JSON import/export shape (one question; id/sort_order/archived optional).
export interface QuestionImport {
  slug: string;
  title: string;
  prompt?: string;
  inputs?: string | null;
  fields: QuestionField[];
  default_minutes?: number;
}

// A session row (the live-question state). `fields` is the snapshot (may carry
// correct_choice — server-side only; stripped before reaching students).
// icw_sessions is an instructor-action row, so its clock timestamps
// (opened_at/closes_at/closed_at) are KEPT by the de-identification (plan §2.5).
export interface SessionRow {
  id: string;
  question_id: string | null;
  question_slug: string | null;
  question_title: string;
  question_prompt: string;
  inputs: string | null;
  fields: QuestionField[];
  section_id: string; // the section this run belongs to (NOT NULL in DB)
  label: string | null;
  is_warmup: boolean; // "warm-up (doesn't count)" — excluded from participation
  opened_at: string;
  closes_at: string;
  closed_at: string | null;
  created_at?: string;
}

// icw_submissions shape after de-identification (migration 202614): a bigserial
// `id` and a `submitted` boolean replace the submitted_at/updated_at/created_at
// timestamps (an account-linked row carries no time-of-day — plan §2.5).
// Draft-vs-submitted derives from the boolean + the session close (whose clock
// lives on icw_sessions). History/draft ordering is by id.
export interface SubmissionRow {
  id: string;
  session_id: string;
  account_id: string;
  responses: Record<string, string>;
  submitted: boolean;
}
