// Sample-quiz math (sample-quizzes plan — development/shared/
// SAMPLE_QUIZZES_PLAN.md, "The samples helper"). Samples are a
// presentation-layer chunking of ONE persisted pool order: sample k covers
// order_index in [k·S, (k+1)·S). This module is PURE and is the single
// source of truth for the derived quantities — EVERY consumer (attempt
// state, participation, nudge, admin, offline exports) goes through it:
//
//   S     = sample_size_override ?? required_count (per-sample size, ≥ 1;
//           the seed's Σ draws is the default, the admin override wins)
//   E_eff = min(expected_samples, samplesSupported) — the DISPLAYED and
//           TARGETED expected count; a pool too small to fill E samples
//           caps the ladder honestly instead of promising an unreachable
//           "of 6"
//   R     = min(S × expected_samples, pool_size) — the homework /
//           participation target; done-state, nudge, meters and roster
//           denominators all use R, and is_homework = order_index < R
//           (derived at read time, never stored)

/** Per-module runtime settings (modules.required_count + the two app-owned
 *  columns added by 202616_sample_settings.sql). */
export interface SampleSettings {
  /** Seeder-owned Σ draws — the default per-sample size. */
  required_count: number;
  /** Admin override for the per-sample size; null = use required_count. */
  sample_size_override: number | null;
  /** How many samples count for participation (default 6). */
  expected_samples: number;
}

/** S — questions per sample: the override when set, else the seed's
 *  required_count; never below 1. */
export function sampleSize(s: SampleSettings): number {
  return Math.max(1, s.sample_size_override ?? s.required_count);
}

/** How many samples the pool can populate at all: ceil(pool / S) — valid
 *  because the rotation dealer makes every pool question homework-eligible.
 *  0 for an empty pool. */
export function samplesSupported(s: SampleSettings, poolSize: number): number {
  if (poolSize <= 0) return 0;
  return Math.ceil(poolSize / sampleSize(s));
}

/** E_eff — the expected-sample count actually displayed and targeted:
 *  expected_samples, capped by what the pool supports. */
export function effectiveExpected(s: SampleSettings, poolSize: number): number {
  return Math.min(s.expected_samples, samplesSupported(s, poolSize));
}

/** R — the homework/participation target in QUESTIONS: S × expected_samples,
 *  capped by the pool so completion stays reachable. */
export function requiredTotal(s: SampleSettings, poolSize: number): number {
  return Math.min(sampleSize(s) * s.expected_samples, poolSize);
}

/** Real size of sample k (0-based): S, except the final sample may be a
 *  partial chunk — labeled with its true size; 0 past the pool's end. */
export function sampleSizeAt(s: SampleSettings, poolSize: number, k: number): number {
  return Math.max(0, Math.min(sampleSize(s), poolSize - k * sampleSize(s)));
}

/** Which sample (0-based) a persisted order_index belongs to. */
export function sampleIndexOf(orderIndex: number, sampleSizeS: number): number {
  return Math.floor(orderIndex / Math.max(1, sampleSizeS));
}

/** Count of fully-committed samples, given the pool's committed flags in
 *  persisted order. A partial FINAL chunk counts when all of its existing
 *  questions are committed (the plan's honest partial-sample completion).
 *  UI meter shows min(samplesCompleted, E_eff) of E_eff; extras chip shows
 *  max(0, samplesCompleted − E_eff). */
export function samplesCompleted(committedInOrder: boolean[], sampleSizeS: number): number {
  const size = Math.max(1, sampleSizeS);
  let done = 0;
  for (let start = 0; start < committedInOrder.length; start += size) {
    const end = Math.min(start + size, committedInOrder.length);
    let all = true;
    for (let i = start; i < end; i++) {
      if (!committedInOrder[i]) {
        all = false;
        break;
      }
    }
    if (all) done++;
  }
  return done;
}
