import { describe, it, expect } from "vitest";
import {
  toClientQuestion,
  buildReveal,
  assertNoNeverClient,
  NEVER_CLIENT,
  REVEAL_ONLY,
} from "./strip";
import type { QuestionRow } from "./types";

const mcqRow: QuestionRow = {
  id: "q1",
  module_id: "w1",
  type: "mcq",
  prompt: "What prints?",
  source: "MCQ-01",
  choices: [
    { id: "a", text: "1" },
    { id: "b", text: "2" },
  ],
  correct_choice: "b",
  explanation: "because reasons",
  choice_explanations: { a: "a is wrong", b: "b is right" },
  ideal_answer: null,
  rubric: null,
  topic: "x",
  topic_group: "mcq-debug",
  difficulty: 2,
  inputs: null,
};

const saRow: QuestionRow = {
  id: "q2",
  module_id: "w1",
  type: "short_answer",
  prompt: "Explain grain.",
  source: "R1-Q1",
  choices: null,
  correct_choice: null,
  explanation: null,
  choice_explanations: null,
  ideal_answer: "the secret ideal answer",
  rubric: "the secret rubric",
  topic: "Python core",
  topic_group: "python-core",
  difficulty: 2,
  inputs: null,
};

describe("strip boundary (v2): pre-commit hides keys AND rubric", () => {
  it("toClientQuestion drops every reveal-only and never-client field", () => {
    const c = toClientQuestion(mcqRow, { order_index: 0, is_homework: true });
    const keys = Object.keys(c);
    for (const f of [...REVEAL_ONLY, ...NEVER_CLIENT]) {
      expect(keys).not.toContain(f);
    }
    expect(c.choices).toEqual(mcqRow.choices); // verbatim, no correctness marker
    expect(JSON.stringify(c)).not.toContain("because reasons");
    expect(JSON.stringify(c)).not.toContain("b is right");
    expect(c).not.toHaveProperty("correct_choice");
  });

  it("short-answer client question carries no ideal_answer or rubric", () => {
    const c = toClientQuestion(saRow, { order_index: 1, is_homework: true });
    const s = JSON.stringify(c);
    expect(s).not.toContain("secret ideal");
    expect(s).not.toContain("secret rubric");
    expect(c.choices).toBeNull();
  });
});

describe("strip boundary (v2): reveal exposes keys only after commit", () => {
  it("buildReveal returns the MCQ key + per-choice rationale, never the rubric", () => {
    const r = buildReveal(mcqRow, {
      selected_choice: "a",
      is_correct: false,
      ai_evaluation: null,
      ai_evaluated_at: null,
    });
    expect(r.correct_choice).toBe("b");
    expect(r.choice_explanations).toEqual({ a: "a is wrong", b: "b is right" });
    expect(r.is_correct).toBe(false);
    expect(r.eval_status).toBe("none");
    expect(JSON.stringify(r)).not.toContain("rubric");
  });

  it("short-answer reveal shows the model answer and eval lifecycle", () => {
    const pending = buildReveal(saRow, {
      selected_choice: null,
      is_correct: null,
      ai_evaluation: null,
      ai_evaluated_at: null,
    });
    expect(pending.ideal_answer).toBe("the secret ideal answer");
    expect(pending.eval_status).toBe("pending");

    const done = buildReveal(saRow, {
      selected_choice: null,
      is_correct: null,
      ai_evaluation: { feedback_markdown: "close!", prompt_version: "abc123def456" },
      ai_evaluated_at: "2026-09-01T00:00:00Z",
    });
    expect(done.ai_evaluation?.feedback_markdown).toBe("close!");
    expect(done.eval_status).toBe("done");
    // The rubric must never appear even on a fully-revealed short answer.
    expect(JSON.stringify(done)).not.toContain("secret rubric");
    // prompt_version is server-only provenance — the reveal payload carries
    // ONLY feedback_markdown.
    expect(JSON.stringify(done)).not.toContain("prompt_version");
    expect(JSON.stringify(done)).not.toContain("abc123def456");
    expect(done.ai_evaluation).toEqual({ feedback_markdown: "close!" });
  });

  it("a detailed failure marker maps to 'failed' with NO body — message/at/attempts never leave the server", () => {
    const failed = buildReveal(saRow, {
      selected_choice: null,
      is_correct: null,
      ai_evaluation: {
        error: true,
        message: "OpenRouter HTTP 502 secret-provider-detail",
        at: "2026-07-07T00:00:00.000Z",
        attempts: 2,
        prompt_version: "abc123def456",
      },
      ai_evaluated_at: "2026-07-07T00:00:00.000Z",
    });
    expect(failed.eval_status).toBe("failed");
    expect(failed.ai_evaluation).toBeNull();
    const s = JSON.stringify(failed);
    expect(s).not.toContain("OpenRouter");
    expect(s).not.toContain("secret-provider-detail");
    expect(s).not.toContain("message");
    expect(s).not.toContain("attempts");
    expect(s).not.toContain("2026-07-07T00:00:00.000Z");
    expect(s).not.toContain("prompt_version");
    expect(s).not.toContain("abc123def456");
  });

  it("a legacy bare {error:true} row still reads as 'failed'", () => {
    const legacy = buildReveal(saRow, {
      selected_choice: null,
      is_correct: null,
      ai_evaluation: { error: true },
      ai_evaluated_at: "2026-06-01T00:00:00Z",
    });
    expect(legacy.eval_status).toBe("failed");
    expect(legacy.ai_evaluation).toBeNull();
  });
});

describe("assertNoNeverClient", () => {
  it("passes on a clean payload (reveal fields are allowed)", () => {
    const clean = {
      items: [
        { question: toClientQuestion(mcqRow, { order_index: 0, is_homework: true }) },
        {
          reveal: buildReveal(mcqRow, {
            selected_choice: "b",
            is_correct: true,
            ai_evaluation: null,
            ai_evaluated_at: null,
          }),
        },
      ],
    };
    expect(() => assertNoNeverClient(clean)).not.toThrow();
  });

  it("throws only if the rubric leaks, at any depth", () => {
    expect(() => assertNoNeverClient({ a: { b: [{ rubric: "x" }] } })).toThrow();
    expect(() => assertNoNeverClient({ deep: { rubric: "x" } })).toThrow();
    // reveal-only keys do NOT trip the guard:
    expect(() => assertNoNeverClient({ correct_choice: "b" })).not.toThrow();
    expect(() => assertNoNeverClient({ explanation: "x" })).not.toThrow();
  });
});
