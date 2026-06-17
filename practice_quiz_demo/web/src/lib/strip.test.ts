import { describe, it, expect } from "vitest";
import { toClientQuestion, assertNoInstructorFields, INSTRUCTOR_ONLY_FIELDS } from "./strip";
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
  ideal_answer: null,
  rubric: null,
  topic: "x",
  topic_group: "mcq-debug",
  difficulty: 2,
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
  ideal_answer: "the secret ideal answer",
  rubric: "the secret rubric",
  topic: "Python core",
  topic_group: "python-core",
  difficulty: 2,
};

describe("instructor-field stripping boundary (PRD §4, §16)", () => {
  it("toClientQuestion drops every instructor-only field", () => {
    const c = toClientQuestion(mcqRow, { slot_index: 1, order_index: 0, is_practice: false });
    const keys = Object.keys(c);
    for (const f of INSTRUCTOR_ONLY_FIELDS) {
      expect(keys).not.toContain(f);
    }
    // choices preserved verbatim but with no correctness marker
    expect(c.choices).toEqual(mcqRow.choices);
    expect(JSON.stringify(c)).not.toContain("because reasons");
    // No "correct_choice" property anywhere (the choice ids themselves are fine).
    expect(c).not.toHaveProperty("correct_choice");
  });

  it("short-answer client question carries no ideal_answer or rubric", () => {
    const c = toClientQuestion(saRow, { slot_index: 2, order_index: 1, is_practice: false });
    const s = JSON.stringify(c);
    expect(s).not.toContain("secret ideal");
    expect(s).not.toContain("secret rubric");
    expect(c.choices).toBeNull();
  });

  it("assertNoInstructorFields passes on a clean payload", () => {
    const clean = {
      questions: [
        toClientQuestion(mcqRow, { slot_index: 1, order_index: 0, is_practice: false }),
        toClientQuestion(saRow, { slot_index: 2, order_index: 1, is_practice: false }),
      ],
    };
    expect(() => assertNoInstructorFields(clean)).not.toThrow();
  });

  it("assertNoInstructorFields throws if a key leaks at any depth", () => {
    expect(() => assertNoInstructorFields({ a: { b: [{ correct_choice: "b" }] } })).toThrow();
    expect(() => assertNoInstructorFields({ ideal_answer: "x" })).toThrow();
    expect(() => assertNoInstructorFields({ deep: { rubric: "x" } })).toThrow();
    expect(() => assertNoInstructorFields({ explanation: "x" })).toThrow();
  });
});
