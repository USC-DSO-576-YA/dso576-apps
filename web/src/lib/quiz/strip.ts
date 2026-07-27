import {
  assertNoAnswerKeyPreCommit,
  assertStudentSafeParts,
  hasAsyncEval,
  isCoding,
  partKindSpec,
  type PartGrade,
  type PartReveal,
} from "./parts";
import type {
  ClientItem,
  ClientQuestion,
  EvalStatus,
  ItemReveal,
  QuestionRow,
} from "./types";

// The instructor-field boundary (parts model). Two tiers:
//   * NEVER_CLIENT — must NEVER reach the browser in any payload (the grading
//     rubric). assertNoNeverClient() hard-fails if one leaks.
//   * REVEAL_ONLY — hidden BEFORE commit, but legitimately returned AFTER a
//     student commits an item (the whole answer_key: per-part keys,
//     explanations, model answers). Carried only inside ItemReveal.
// toClientQuestion() (pre-commit) strips BOTH tiers — parts are rebuilt via the
// per-kind clientConfig allowlist AND checked by assertStudentSafeParts, so
// seeder residue inside a stored part is caught at serve time, not shipped.
// buildReveal() adds the key material back for a committed item, rendering
// verdicts from the STORED part_correct (never re-grading at read).

export const NEVER_CLIENT = ["rubric"] as const;
export const REVEAL_ONLY = ["answer_key"] as const;

/** Question fields the student may see before committing (no keys, no rubric).
 *  Per-kind shaping is data-driven from the parts.ts registry — a new kind
 *  needs no edit here. */
export function toClientQuestion(
  q: Pick<QuestionRow, "id" | "route" | "title" | "prompt" | "parts">,
  placement: { order_index: number; is_homework: boolean }
): ClientQuestion {
  // App-side defense against seeder residue: a stored part carrying key
  // material throws here (allowlist walk) instead of reaching the browser.
  assertStudentSafeParts(q.parts);
  return {
    id: q.id,
    route: q.route,
    title: q.title,
    prompt: q.prompt,
    // Allowlist REBUILD per part — clientConfig cannot even receive a PartKey.
    parts: q.parts.map((p) => partKindSpec(p.kind).clientConfig(p)),
    order_index: placement.order_index,
    is_homework: placement.is_homework,
    is_coding: isCoding(q.parts),
    has_open_parts: hasAsyncEval(q.parts),
  };
}

/** The committed item's stored grade/eval state (attempt_items columns). */
export interface CommittedItemFields {
  /** Stored per-part grades from commit time — the reveal's ONLY grade source. */
  part_correct: Record<string, PartGrade> | null;
  /** Stored AND-over-auto-parts verdict (null when no auto parts). */
  is_correct: boolean | null;
  // A failed eval is stored as {error:true, message?, attempts?} (older rows:
  // bare {error:true}). The diagnostic fields are SERVER-ONLY — the reveal maps
  // any error marker to eval_status "failed" and drops the body. There is no
  // stored `at` timestamp (attempt_items carry no time-of-day — plan §2.5).
  // prompt_version (grading-prompt provenance, see llm.ts promptVersion) is
  // stored on successes AND failures and is likewise SERVER-ONLY: the reveal
  // rebuilds the payload with feedback_markdown alone.
  ai_evaluation: {
    feedback_markdown?: string;
    prompt_version?: string;
    error?: boolean;
    message?: string;
    attempts?: number;
  } | null;
}

/** Async-eval lifecycle: auto-only questions are always "none"; for the rest,
 *  no evaluation yet => "pending", a stored error marker => "failed" (fallback
 *  list exhausted), otherwise "done". */
function evalStatusOf(
  hasOpen: boolean,
  ev: CommittedItemFields["ai_evaluation"]
): EvalStatus {
  if (!hasOpen) return "none";
  if (!ev) return "pending";
  if (ev.error) return "failed";
  return "done";
}

/**
 * Build the reveal payload for a COMMITTED item. `rubric` is intentionally
 * never read here (the registry's reveal seam cannot even name it — no type in
 * parts.ts has a rubric field). Per-part reveal payloads come from the parts.ts
 * registry, rendered from the STORED part_correct grades — buildReveal never
 * re-grades, so a later answer_key revision can't make displayed marks disagree
 * with stored grades (the seeder re-grades stored items instead, §4). A failed
 * eval exposes NO ai_evaluation body to the client — the stored
 * message/attempts diagnostics never leave the server.
 */
export function buildReveal(
  q: Pick<QuestionRow, "parts" | "answer_key">,
  item: CommittedItemFields
): ItemReveal {
  const hasOpen = hasAsyncEval(q.parts);
  const evalStatus = evalStatusOf(hasOpen, item.ai_evaluation);

  const parts: Record<string, PartReveal> = {};
  let autoTotal = 0;
  let autoCorrect = 0;
  for (const cfg of q.parts) {
    const spec = partKindSpec(cfg.kind);
    const key = q.answer_key.parts[cfg.id];
    if (!key) {
      // Seeder-guaranteed coverage; a hole is a data bug, never a silent skip.
      throw new Error(`answer_key has no entry for part "${cfg.id}"`);
    }
    const stored = item.part_correct?.[cfg.id] ?? null;
    parts[cfg.id] = spec.reveal(cfg, key, spec.grade ? stored : null);
    if (spec.grade) {
      autoTotal += 1;
      if (stored?.correct === true) autoCorrect += 1;
    }
  }

  return {
    parts,
    auto_parts_correct: autoCorrect,
    auto_parts_total: autoTotal,
    has_open_parts: hasOpen,
    is_correct: item.is_correct,
    explanation: q.answer_key.explanation ?? null,
    ai_evaluation:
      evalStatus === "done"
        ? { feedback_markdown: item.ai_evaluation?.feedback_markdown }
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

/**
 * Second guard, wired next to assertNoNeverClient in the student routes: every
 * PRE-COMMIT item (reveal === null) must name no answer-key material at any
 * depth (assertNoAnswerKeyPreCommit's banned-key walk). Committed items are
 * skipped — their reveal legitimately carries key fields.
 */
export function assertNoPreCommitLeaks(items: ClientItem[]): void {
  for (const item of items) {
    if (item.reveal === null) assertNoAnswerKeyPreCommit(item);
  }
}
