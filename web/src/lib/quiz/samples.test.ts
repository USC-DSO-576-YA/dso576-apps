import { describe, it, expect } from "vitest";
import {
  sampleSize,
  samplesSupported,
  effectiveExpected,
  requiredTotal,
  sampleSizeAt,
  sampleIndexOf,
  samplesCompleted,
  type SampleSettings,
} from "./samples";

// Sample-quiz math invariants (SAMPLE_QUIZZES_PLAN.md, "The samples helper"):
// S from override-else-seed, E_eff honestly capped by the pool, R capped so
// completion stays reachable, partial final samples sized and counted truly.

const settings = (
  required_count: number,
  sample_size_override: number | null,
  expected_samples: number
): SampleSettings => ({ required_count, sample_size_override, expected_samples });

describe("sampleSize: S = override ?? required_count, min 1", () => {
  it("uses the seed's required_count when there is no override", () => {
    expect(sampleSize(settings(2, null, 6))).toBe(2);
    expect(sampleSize(settings(10, null, 1))).toBe(10);
  });

  it("the admin override wins over the seed size", () => {
    expect(sampleSize(settings(10, 2, 6))).toBe(2);
  });

  it("never drops below 1 (degenerate settings)", () => {
    expect(sampleSize(settings(0, null, 6))).toBe(1);
  });
});

describe("target sizing: E_eff and R", () => {
  it("pool 20, S 2, E 6 — plenty of pool: E_eff 6, R 12", () => {
    const s = settings(2, null, 6);
    expect(samplesSupported(s, 20)).toBe(10);
    expect(effectiveExpected(s, 20)).toBe(6);
    expect(requiredTotal(s, 20)).toBe(12);
  });

  it("pool 5, S 2, E 6 — small pool caps the ladder honestly", () => {
    const s = settings(2, null, 6);
    expect(samplesSupported(s, 5)).toBe(3); // ceil(5/2)
    expect(effectiveExpected(s, 5)).toBe(3); // never promises "of 6"
    expect(requiredTotal(s, 5)).toBe(5); // completion stays reachable
  });

  it("pool 151, S 10, E 1 — the grandfathered legacy shape: R = 10", () => {
    const s = settings(10, null, 1);
    expect(requiredTotal(s, 151)).toBe(10);
    expect(effectiveExpected(s, 151)).toBe(1);
  });

  it("override interaction: seed 10, override 2, E 6, pool 151 → R 12", () => {
    const s = settings(10, 2, 6);
    expect(sampleSize(s)).toBe(2);
    expect(requiredTotal(s, 151)).toBe(12);
    expect(effectiveExpected(s, 151)).toBe(6);
  });

  it("empty pool supports zero samples: E_eff 0, R 0", () => {
    const s = settings(2, null, 6);
    expect(samplesSupported(s, 0)).toBe(0);
    expect(effectiveExpected(s, 0)).toBe(0);
    expect(requiredTotal(s, 0)).toBe(0);
  });
});

describe("sampleSizeAt: partial final sample labeled with its real size", () => {
  const s = settings(2, null, 6);

  it("full samples are S questions; the final one is the remainder", () => {
    // pool 5, S 2 → samples of 2, 2, 1
    expect(sampleSizeAt(s, 5, 0)).toBe(2);
    expect(sampleSizeAt(s, 5, 1)).toBe(2);
    expect(sampleSizeAt(s, 5, 2)).toBe(1);
  });

  it("floors at 0 past the pool's end", () => {
    expect(sampleSizeAt(s, 5, 3)).toBe(0);
    expect(sampleSizeAt(s, 0, 0)).toBe(0);
  });

  it("per-sample sizes sum to the pool", () => {
    const total = [0, 1, 2, 3, 4]
      .map((k) => sampleSizeAt(s, 7, k))
      .reduce((a, b) => a + b, 0);
    expect(total).toBe(7);
  });
});

describe("sampleIndexOf: order_index → sample number", () => {
  it("chunks by floor(order_index / S)", () => {
    expect(sampleIndexOf(0, 2)).toBe(0);
    expect(sampleIndexOf(1, 2)).toBe(0);
    expect(sampleIndexOf(2, 2)).toBe(1);
    expect(sampleIndexOf(11, 2)).toBe(5);
    expect(sampleIndexOf(9, 10)).toBe(0);
    expect(sampleIndexOf(10, 10)).toBe(1);
  });
});

describe("samplesCompleted: fully-committed chunks", () => {
  it("counts only chunks whose every question is committed", () => {
    // S=2: [done, done | done, NOT | ...] → 1
    expect(samplesCompleted([true, true, true, false], 2)).toBe(1);
    expect(samplesCompleted([true, true, true, true], 2)).toBe(2);
    expect(samplesCompleted([false, true, true, true], 2)).toBe(1);
  });

  it("a partial FINAL chunk counts when all its existing questions commit", () => {
    // pool 5, S 2 → chunks [0,1] [2,3] [4]; the lone final question done.
    expect(samplesCompleted([true, true, true, true, true], 2)).toBe(3);
    expect(samplesCompleted([true, true, true, true, false], 2)).toBe(2);
    expect(samplesCompleted([true, true, false, false, true], 2)).toBe(2);
  });

  it("empty pool has zero completed samples", () => {
    expect(samplesCompleted([], 2)).toBe(0);
  });
});
