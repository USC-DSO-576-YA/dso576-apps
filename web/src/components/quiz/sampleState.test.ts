import { describe, it, expect } from "vitest";
import {
  deriveSampleUi,
  meterText,
  practiceDoneMessage,
  questionHeading,
  sampleOf,
  signpostText,
  type SampleModule,
} from "./sampleState";
import type { ClientItem } from "@/lib/quiz/types";

// The /quiz sample-ladder UI derivation (SAMPLE_QUIZZES_PLAN.md, "Student
// UI"): header + meter sentences templated on E_eff (never a hardcoded 6),
// in-progress sub-state so the meter never looks stuck, honest partial final
// samples, and the "+n extra done" chip past E_eff.

function item(orderIndex: number, committed: boolean): ClientItem {
  return {
    question: {
      id: `q${orderIndex}`,
      route: "A",
      title: `Question ${orderIndex}`,
      prompt: "p",
      parts: [],
      order_index: orderIndex,
      is_homework: true,
      is_coding: false,
      has_open_parts: false,
    },
    answers: {},
    is_committed: committed,
    reveal: null,
  };
}

/** Pool of `size` items with the first `committed` committed (sequential). */
function pool(size: number, committed: number): ClientItem[] {
  return Array.from({ length: size }, (_, i) => item(i, i < committed));
}

const mod = (
  sample_size: number,
  expected_samples: number,
  required_total: number
): SampleModule => ({ sample_size, expected_samples, required_total });

describe("deriveSampleUi", () => {
  it("mid-ladder: 2 samples done, sample 3 on its first question", () => {
    // S=2, E=6, pool 20 → R=12; 5 committed = 2 full samples + 1 into sample 3.
    const ui = deriveSampleUi({
      items: pool(20, 5),
      pool_size: 20,
      module: mod(2, 6, 12),
    });
    expect(ui.samplesDone).toBe(2);
    expect(ui.doneShown).toBe(2);
    expect(ui.extrasDone).toBe(0);
    expect(ui.allExpectedDone).toBe(false);
    expect(ui.currentSample).toBe(2); // 0-based → "sample 3"
    expect(ui.currentQuestion).toBe(2); // order 5 is the 2nd of sample 3
    expect(ui.currentSampleSize).toBe(2);
  });

  it("past E_eff: extras counted, meter capped at E", () => {
    const ui = deriveSampleUi({
      items: pool(20, 16), // 8 samples done
      pool_size: 20,
      module: mod(2, 6, 12),
    });
    expect(ui.samplesDone).toBe(8);
    expect(ui.doneShown).toBe(6);
    expect(ui.extrasDone).toBe(2);
    expect(ui.allExpectedDone).toBe(true);
  });

  it("partial FINAL sample gets its true size", () => {
    // pool 5, S=2 → last sample (index 2) has 1 question.
    const ui = deriveSampleUi({
      items: pool(5, 4),
      pool_size: 5,
      module: mod(2, 3, 5),
    });
    expect(ui.currentSample).toBe(2);
    expect(ui.currentQuestion).toBe(1);
    expect(ui.currentSampleSize).toBe(1);
  });

  it("exhausted pool: no current sample", () => {
    const ui = deriveSampleUi({
      items: pool(4, 4),
      pool_size: 4,
      module: mod(2, 2, 4),
    });
    expect(ui.currentSample).toBeNull();
    expect(ui.samplesDone).toBe(2);
    expect(ui.allExpectedDone).toBe(true);
  });

  it("derives committed flags from order_index, not array order", () => {
    const items = [item(2, false), item(0, true), item(1, true), item(3, false)];
    const ui = deriveSampleUi({ items, pool_size: 4, module: mod(2, 2, 4) });
    expect(ui.samplesDone).toBe(1);
    expect(ui.currentSample).toBe(1);
    expect(ui.currentQuestion).toBe(1);
  });
});

describe("questionHeading", () => {
  const m = mod(2, 6, 12);

  it("inside the expected ladder: 'Sample quiz k of E · Question j of size'", () => {
    expect(questionHeading(m, 20, 0)).toBe("Sample quiz 1 of 6 · Question 1 of 2");
    expect(questionHeading(m, 20, 5)).toBe("Sample quiz 3 of 6 · Question 2 of 2");
  });

  it("past E_eff: '(extra)' replaces the 'of E'", () => {
    expect(questionHeading(m, 20, 12)).toBe("Sample quiz 7 (extra) · Question 1 of 2");
  });

  it("partial final sample is labeled with its real size", () => {
    expect(questionHeading(mod(2, 3, 5), 5, 4)).toBe(
      "Sample quiz 3 of 3 · Question 1 of 1"
    );
  });

  it("is templated on E_eff — no hardcoded 6", () => {
    expect(questionHeading(mod(3, 4, 12), 30, 0)).toBe(
      "Sample quiz 1 of 4 · Question 1 of 3"
    );
  });
});

describe("meterText", () => {
  it("in-progress sub-state (never looks stuck)", () => {
    const ui = deriveSampleUi({ items: pool(20, 5), pool_size: 20, module: mod(2, 6, 12) });
    expect(meterText(ui)).toBe(
      "Sample quizzes: 2 of 6 · sample 3 in progress (question 2 of 2)"
    );
  });

  it("past E_eff: ✓, the '+n extra done' chip, AND the extra in progress", () => {
    const ui = deriveSampleUi({ items: pool(20, 16), pool_size: 20, module: mod(2, 6, 12) });
    expect(meterText(ui)).toBe(
      "Sample quizzes: 6 of 6 ✓ · +2 extra done · sample 9 (extra) in progress (question 1 of 2)"
    );
  });

  it("exactly at E_eff with no extras: ✓ + the next extra in progress, no chip", () => {
    const ui = deriveSampleUi({ items: pool(20, 12), pool_size: 20, module: mod(2, 6, 12) });
    expect(meterText(ui)).toBe(
      "Sample quizzes: 6 of 6 ✓ · sample 7 (extra) in progress (question 1 of 2)"
    );
  });

  it("mid-extra-sample: half of extra sample 7 committed (the QA case)", () => {
    const ui = deriveSampleUi({ items: pool(20, 13), pool_size: 20, module: mod(2, 6, 12) });
    expect(meterText(ui)).toBe(
      "Sample quizzes: 6 of 6 ✓ · sample 7 (extra) in progress (question 2 of 2)"
    );
  });

  it("extras done + mid-next: chip and in-progress fragment together", () => {
    const ui = deriveSampleUi({ items: pool(20, 15), pool_size: 20, module: mod(2, 6, 12) });
    expect(meterText(ui)).toBe(
      "Sample quizzes: 6 of 6 ✓ · +1 extra done · sample 8 (extra) in progress (question 2 of 2)"
    );
  });

  it("pool fully committed: NO stale in-progress — the endgame takes over", () => {
    const exhausted = deriveSampleUi({
      items: pool(20, 20),
      pool_size: 20,
      module: mod(2, 6, 12),
    });
    expect(meterText(exhausted)).toBe("Sample quizzes: 6 of 6 ✓ · +4 extra done");
    // Exhaustion exactly AT the E boundary: bare ✓, no chip, no fragment.
    const atE = deriveSampleUi({ items: pool(4, 4), pool_size: 4, module: mod(2, 2, 4) });
    expect(meterText(atE)).toBe("Sample quizzes: 2 of 2 ✓");
  });
});

describe("copy templates", () => {
  it("signpost carries the stakes, templated on E_eff", () => {
    expect(signpostText(6)).toBe(
      "6 sample quizzes each week — completing all 6 counts for participation. More are available after."
    );
    expect(signpostText(3)).toContain("3 sample quizzes each week");
  });

  it("quiet steady-state line", () => {
    expect(practiceDoneMessage(6)).toBe(
      "All 6 sample quizzes done ✓ — recorded for participation. Everything past this point is optional extra practice."
    );
  });
});

describe("sampleOf", () => {
  it("maps an order_index to its 0-based sample", () => {
    expect(sampleOf(mod(2, 6, 12), 0)).toBe(0);
    expect(sampleOf(mod(2, 6, 12), 5)).toBe(2);
    expect(sampleOf(mod(2, 6, 12), 12)).toBe(6);
  });
});
