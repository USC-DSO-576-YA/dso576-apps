// Shared domain types (parts model, 2026-07). Reveal-only and never-client
// fields are NOT part of the pre-commit ClientQuestion type; they appear only
// inside ItemReveal, which the server attaches once an item is committed (see
// strip.ts). Design: development/log/2026-07-23-quiz-parts-model-plan.md §§3–5.

// The per-part shapes live in the parts.ts registry — adding a part kind is one
// registry entry, and these types follow. (Type-only import: no runtime cycle.)
import type {
  AnswerKey,
  ClientPartConfig,
  PartAnswer,
  PartConfig,
  PartReveal,
} from "./parts";

export interface Choice {
  id: string;
  text: string;
}

/** One draw: `count` questions from bank route `route` — sizing ONE sample
 *  quiz (Σ count = modules.required_count = the per-sample size S). The
 *  per-route counts feed the seeder's satisfiability checks; they no longer
 *  shape runtime composition (the route-rotation dealer in selection.ts does —
 *  see development/shared/SAMPLE_QUIZZES_PLAN.md, "Semantic shift"). */
export interface Draw {
  route: string;
  count: number;
}

/** Full question row as stored in Postgres (includes reveal-only + rubric). */
export interface QuestionRow {
  id: string;
  module_id: string;
  /** Bank id NN-QNN — upsert key with module_id. */
  source: string;
  /** Bank Route/Group letter; the selection stratum. */
  route: string;
  /** Student-facing, spoiler-free heading. */
  title: string;
  /** Markdown (GFM tables + fenced code). */
  prompt: string;
  /** Ordered student-safe part configs — NO key material lives here. */
  parts: PartConfig[];
  // reveal-only — shown ONLY after the item is committed (see strip.ts):
  answer_key: AnswerKey;
  // NEVER sent to the client at all (null unless the question has open parts):
  rubric: string | null;
}

/** Minimal question metadata needed to run route-draw selection. */
export interface QuestionMeta {
  id: string;
  route: string;
}

/** What a student may see BEFORE committing: NO keys, NO rubric. */
export interface ClientQuestion {
  id: string;
  /** Bank route letter (student-safe) — keys route_labels section headers. */
  route: string;
  title: string;
  prompt: string;
  /** Allowlist-rebuilt per-part configs (spec.clientConfig — see strip.ts). */
  parts: ClientPartConfig[];
  order_index: number;
  is_homework: boolean; // order_index < R (ClientModule.required_total)
  // Derived facets (from parts — there is no stored type column):
  /** Any code part ⇒ the UI shows the Python-editor treatment / coding pill. */
  is_coding: boolean;
  /** Any text/code part ⇒ the async AI-feedback flow runs after commit. */
  has_open_parts: boolean;
}

/** Open-part AI evaluation lifecycle, surfaced to the client. */
export type EvalStatus = "none" | "pending" | "done" | "failed";

/** What the server attaches to a COMMITTED item (the reveal). Every per-part
 *  verdict/mark is rendered from the STORED grade (attempt_items.part_correct)
 *  — never re-graded at read time, so stored grades and displayed marks can
 *  never disagree. */
export interface ItemReveal {
  /** Per-part reveal payloads, keyed by part id. */
  parts: Record<string, PartReveal>;
  /** Auto parts graded correct / total auto parts. Instructor surfaces show
   *  THESE numbers; a bare "Correct" badge is only honest for auto-only
   *  questions (§4 semantics). */
  auto_parts_correct: number;
  auto_parts_total: number;
  has_open_parts: boolean;
  /** AND over auto parts (stored at commit); null when there are none. */
  is_correct: boolean | null;
  /** Question-level closing walkthrough (answer_key.explanation). */
  explanation: string | null;
  // Open-part AI feedback (markdown, no grade). May be absent until graded.
  ai_evaluation: { feedback_markdown?: string } | null;
  eval_status: EvalStatus;
}

/** One question + the student's draft/committed state, as sent to the client.
 *  `answers` is the stored partial map {partId: PartAnswer}; the empty-cell
 *  convention applies (missing entry = unanswered). */
export interface ClientItem {
  question: ClientQuestion;
  answers: Record<string, PartAnswer>;
  is_committed: boolean;
  reveal: ItemReveal | null; // present iff is_committed
}

/** Client-safe module summary. The sample-quiz sizing trio (S / E_eff / R) is
 *  derived server-side via lib/quiz/samples.ts (SAMPLE_QUIZZES_PLAN.md,
 *  "Client contract") — clients never recompute it from raw settings. */
export interface ClientModule {
  slug: string;
  label: string;
  description: string | null;
  quiz_number: number;
  /** S — questions per sample quiz (admin override ?? seed required_count). */
  sample_size: number;
  /** E_eff — expected sample count, ALREADY capped server-side by what the
   *  pool supports (never promises an unreachable "of 6"). */
  expected_samples: number;
  /** R — the homework/participation target in questions:
   *  min(S × expected_samples, pool_size). is_homework = order_index < R. */
  required_total: number;
  /** {route: human label} — section headers for the route-grouped display. */
  route_labels: Record<string, string>;
}

/** Full client-safe state for an attempt (GET /api/quiz/attempt). */
export interface AttemptState {
  /** The account's public pseudonymous HANDLE (never a real name — plan §2.6). */
  handle: string;
  section_id: string | null;
  module: ClientModule;
  items: ClientItem[];
  homework_committed: number; // committed among the first R (module.required_total)
  pool_committed: number; // committed across the whole pool
  pool_size: number;
}
