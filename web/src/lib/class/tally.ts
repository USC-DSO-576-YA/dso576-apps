// Pure tally math for the projector view (no DB, injected data only — same
// testing philosophy as live.ts). Computes anonymous per-field counts from a
// session's snapshot fields + its submissions:
//   - mcq  → per-choice counts (only valid, non-empty choice ids count)
//   - text/code → an "answered" count (non-blank after trim); NEVER the text itself
// PREVIEW submissions are excluded from every number here, matching the live
// monitor's rule (preview work counts nowhere — OPERATIONS.md §11).

import type { QuestionField } from "./types";

/** The slice of a submission the tally needs (route passes richer rows). */
export interface TallySubmission {
  responses: Record<string, string>;
  is_preview: boolean;
}

export interface ChoiceTally {
  id: string;
  text: string;
  count: number;
}

/** One field as the projector renders it (admin-only: carries correct_choice). */
export interface FieldTally {
  id: string;
  label: string;
  type: "text" | "mcq" | "code";
  /** mcq: valid choice picks; text/code: non-blank responses. */
  answered: number;
  /** Per-choice counts (mcq only, in authored order). */
  choices: ChoiceTally[] | null;
  /** ADMIN-ONLY (the projector route is requireAdmin-gated). */
  correct_choice: string | null;
}

/** Submissions that count: any non-preview row (draft or finalized) — the same
 *  rule as the live monitor's submitted_count. */
export function countedSubmissions<T extends TallySubmission>(subs: T[]): T[] {
  return subs.filter((s) => !s.is_preview);
}

/** Anonymous per-field tallies for a session snapshot. */
export function computeFieldTallies(
  fields: QuestionField[],
  subs: TallySubmission[]
): FieldTally[] {
  const counted = countedSubmissions(subs);
  return fields.map((f) => {
    if (f.type === "mcq") {
      const choices = (f.choices ?? []).map((c) => ({
        id: c.id,
        text: c.text,
        count: counted.filter((s) => s.responses[f.id] === c.id).length,
      }));
      return {
        id: f.id,
        label: f.label,
        type: f.type,
        answered: choices.reduce((n, c) => n + c.count, 0),
        choices,
        correct_choice: f.correct_choice ?? null,
      };
    }
    return {
      id: f.id,
      label: f.label,
      type: f.type,
      answered: counted.filter((s) => (s.responses[f.id] ?? "").trim() !== "").length,
      choices: null,
      correct_choice: null,
    };
  });
}
