// Pure derivation of the /quiz sample-ladder UI state (SAMPLE_QUIZZES_PLAN.md,
// "Student UI") — colocated logic-in-ts (liveClass.ts precedent) so the
// header / meter / boundary math is unit-testable without a DOM. ALL math goes
// through lib/quiz/samples.ts (the single source of truth); the module trio
// (S / E_eff / R) arrives server-derived on ClientModule and is never
// recomputed from raw settings here.

import {
  sampleIndexOf,
  sampleSizeAt,
  samplesCompleted,
  type SampleSettings,
} from "@/lib/quiz/samples";
import type { AttemptState } from "@/lib/quiz/types";

/** The ClientModule fields the sample UI derives from. */
export interface SampleModule {
  /** S — questions per sample quiz (server-derived). */
  sample_size: number;
  /** E_eff — expected sample count, ALREADY pool-capped server-side. */
  expected_samples: number;
  /** R — the participation target in questions. */
  required_total: number;
}

/** Everything the runner's header/meter/boundary rendering needs. */
export interface SampleUi {
  /** S (never below 1). */
  sampleSize: number;
  /** E_eff. */
  expected: number;
  /** R. */
  requiredTotal: number;
  poolSize: number;
  /** Fully-committed samples across the WHOLE pool (extras included). */
  samplesDone: number;
  /** Meter numerator: min(samplesDone, expected). */
  doneShown: number;
  /** Extras chip: max(0, samplesDone − expected). */
  extrasDone: number;
  /** The participation set is complete (≡ homework_committed ≥ R). */
  allExpectedDone: boolean;
  /** 0-based sample holding the first uncommitted question; null = exhausted. */
  currentSample: number | null;
  /** 1-based position of that question within its sample; null = exhausted. */
  currentQuestion: number | null;
  /** True size of the current sample (the FINAL sample may be partial). */
  currentSampleSize: number | null;
}

/** samples.ts settings view of a client module: S is already resolved
 *  server-side, so it plays the required_count role with no override. */
function settingsOf(module: SampleModule): SampleSettings {
  return {
    required_count: module.sample_size,
    sample_size_override: null,
    expected_samples: module.expected_samples,
  };
}

/** Derive the sample-ladder UI state from an attempt's items + module trio. */
export function deriveSampleUi(
  state: Pick<AttemptState, "items" | "pool_size"> & { module: SampleModule }
): SampleUi {
  const S = Math.max(1, state.module.sample_size);
  const expected = state.module.expected_samples;
  const sorted = [...state.items].sort(
    (a, b) => a.question.order_index - b.question.order_index
  );
  const samplesDone = samplesCompleted(
    sorted.map((it) => it.is_committed),
    S
  );
  const doneShown = Math.min(samplesDone, expected);
  const first = sorted.find((it) => !it.is_committed);

  let currentSample: number | null = null;
  let currentQuestion: number | null = null;
  let currentSampleSize: number | null = null;
  if (first) {
    const k = sampleIndexOf(first.question.order_index, S);
    currentSample = k;
    currentQuestion = first.question.order_index - k * S + 1;
    currentSampleSize = sampleSizeAt(settingsOf(state.module), state.pool_size, k);
  }

  return {
    sampleSize: S,
    expected,
    requiredTotal: state.module.required_total,
    poolSize: state.pool_size,
    samplesDone,
    doneShown,
    extrasDone: Math.max(0, samplesDone - expected),
    allExpectedDone: expected > 0 && samplesDone >= expected,
    currentSample,
    currentQuestion,
    currentSampleSize,
  };
}

/** Which sample (0-based) an item belongs to. */
export function sampleOf(module: SampleModule, orderIndex: number): number {
  return sampleIndexOf(orderIndex, Math.max(1, module.sample_size));
}

/** The per-question heading above the card: "Sample quiz k of E_eff ·
 *  Question j of sampleSizeAt(k)"; past E_eff: "Sample quiz 7 (extra) ·
 *  Question 1 of 2". A real position signpost, templated on E_eff. */
export function questionHeading(
  module: SampleModule,
  poolSize: number,
  orderIndex: number
): string {
  const S = Math.max(1, module.sample_size);
  const k = sampleIndexOf(orderIndex, S);
  const j = orderIndex - k * S + 1;
  const size = sampleSizeAt(settingsOf(module), poolSize, k);
  const which =
    k < module.expected_samples
      ? `Sample quiz ${k + 1} of ${module.expected_samples}`
      : `Sample quiz ${k + 1} (extra)`;
  return `${which} · Question ${j} of ${size}`;
}

/** The meter sentence — the in-progress sub-state means it never looks stuck,
 *  on BOTH sides of the E_eff boundary (past E the current sample is tagged
 *  "(extra)", mirroring questionHeading); the ✓ and "+n extra done" chip are
 *  REAL TEXT (aria-valuetext mirrors this exact sentence). Once the pool is
 *  fully committed (currentSample null) the fragment drops — the GenerateMore
 *  endgame takes over. */
export function meterText(ui: SampleUi): string {
  const inProgress =
    ui.currentSample !== null
      ? ` · sample ${ui.currentSample + 1}${
          ui.currentSample >= ui.expected ? " (extra)" : ""
        } in progress (question ${ui.currentQuestion} of ${ui.currentSampleSize})`
      : "";
  if (ui.allExpectedDone) {
    const extra = ui.extrasDone > 0 ? ` · +${ui.extrasDone} extra done` : "";
    return `Sample quizzes: ${ui.expected} of ${ui.expected} ✓${extra}${inProgress}`;
  }
  return `Sample quizzes: ${ui.doneShown} of ${ui.expected}${inProgress}`;
}

/** Title-card stakes signpost — templated on E_eff, NEVER a hardcoded 6. */
export function signpostText(expected: number): string {
  return `${expected} sample quizzes each week — completing all ${expected} counts for participation. More are available after.`;
}

/** Title-card honor statement — the syllabus/handout rule ("typed by hand, no
 *  pasting, and on your honour without AI", 01-handout.md; syllabus AI Policy
 *  "The practice quiz is on your honor"), stated ONCE under the signpost. */
export const HONOR_TEXT =
  "Typed by hand, no pasting, and on your honour without AI — this is your training for the in-class quiz. Tutoring with your agent outside the quiz is separate, and encouraged.";

/** The quiet steady-state one-liner once the participation set is done —
 *  rendered ONCE (the loud version lives in the one-time celebration card). */
export function practiceDoneMessage(expected: number): string {
  return `All ${expected} sample quizzes done ✓ — recorded for participation. Everything past this point is optional extra practice.`;
}
