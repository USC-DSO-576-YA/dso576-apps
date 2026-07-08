import { describe, it, expect } from "vitest";
import {
  QUESTION_TYPES,
  QUESTION_TYPE_IDS,
  isQuestionType,
  questionTypeSpec,
  type AnswerFields,
} from "./questionTypes";

// The per-question-type registry: pins each entry's invariants and keeps the
// derived QuestionType union in sync with the database's check constraint.

const EMPTY: AnswerFields = { answer_text: null, selected_choice: null };

describe("registry keys == the DB check constraint", () => {
  it("matches questions.type check (type in ('short_answer','mcq'))", () => {
    // Source of truth: db/schema.sql, `questions` table (~line 153):
    //   type text not null check (type in ('short_answer', 'mcq'))
    // Adding a question type = a registry entry + a migration widening that
    // check; this hardcoded list is the tripwire that keeps them in lockstep.
    expect(QUESTION_TYPE_IDS).toEqual(["mcq", "short_answer"]);
  });

  it("isQuestionType / questionTypeSpec guard unknown DB strings", () => {
    expect(isQuestionType("mcq")).toBe(true);
    expect(isQuestionType("short_answer")).toBe(true);
    expect(isQuestionType("essay")).toBe(false);
    expect(isQuestionType("hasOwnProperty")).toBe(false); // prototype-safe
    expect(() => questionTypeSpec("essay")).toThrow(/unknown question type/);
    expect(questionTypeSpec("mcq")).toBe(QUESTION_TYPES.mcq);
  });
});

describe("every entry (generic invariants a third type must also satisfy)", () => {
  for (const id of QUESTION_TYPE_IDS) {
    const spec = QUESTION_TYPES[id];
    it(`${id}: owns exactly one answer column and gates commit on it`, () => {
      expect(["answer_text", "selected_choice"]).toContain(spec.answerField);
      expect(spec.label.length).toBeGreaterThan(0);
      // Unanswered never commits.
      expect(spec.hasAnswer(EMPTY)).toBe(false);
      // A parsed draft writes ONLY the type's own column.
      const parsed = spec.parseDraft(
        { answer_text: "an answer", selected_choice: "a" },
        { choices: [{ id: "a" }, { id: "b" }] }
      );
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        const other = spec.answerField === "answer_text" ? "selected_choice" : "answer_text";
        expect(parsed.fields[other]).toBeNull();
        expect(parsed.fields[spec.answerField]).not.toBeNull();
        expect(spec.hasAnswer(parsed.fields)).toBe(true);
      }
      // Exactly one grading path: sync at commit XOR async LLM eval.
      expect(spec.gradeAtCommit !== undefined).toBe(!spec.asyncEval);
    });
  }
});

describe("mcq entry", () => {
  const mcq = QUESTION_TYPES.mcq;
  const choices = [{ id: "a" }, { id: "b" }];

  it("grades synchronously at commit against correct_choice", () => {
    expect(mcq.asyncEval).toBe(false);
    expect(mcq.gradeAtCommit).toBeDefined();
    const q = { correct_choice: "b" };
    expect(mcq.gradeAtCommit!(q, { ...EMPTY, selected_choice: "b" })).toBe(true);
    expect(mcq.gradeAtCommit!(q, { ...EMPTY, selected_choice: "a" })).toBe(false);
  });

  it("answers via selected_choice; drafts validate the choice id", () => {
    expect(mcq.answerField).toBe("selected_choice");
    expect(mcq.hasAnswer({ answer_text: "text", selected_choice: null })).toBe(false);
    expect(mcq.parseDraft({ selected_choice: "zzz" }, { choices })).toEqual({
      ok: false,
      error: "bad_choice",
    });
    // Clearing the selection (empty body) is a valid draft.
    expect(mcq.parseDraft({}, { choices })).toEqual({
      ok: true,
      fields: { answer_text: null, selected_choice: null },
    });
  });

  it("client shaping: shows choices, no code editor, no min length; sorts first", () => {
    const cs = [
      { id: "a", text: "1" },
      { id: "b", text: "2" },
    ];
    expect(mcq.clientChoices(cs)).toEqual(cs);
    expect(mcq.clientChoices(null)).toEqual([]); // never null for mcq
    expect(mcq.isCoding("python-coding")).toBe(false);
    expect(mcq.minAnswerChars("whatever")).toBe(0);
    expect(mcq.displayRank("anything")).toBe(0);
  });

  it("reveal: key + explanations, never ideal_answer or an eval body", () => {
    const r = mcq.reveal(
      {
        correct_choice: "b",
        explanation: "why",
        choice_explanations: { a: "no", b: "yes" },
        ideal_answer: null,
      },
      { is_correct: false, ai_evaluation: null },
      "none"
    );
    expect(r).toEqual({
      is_correct: false,
      correct_choice: "b",
      explanation: "why",
      choice_explanations: { a: "no", b: "yes" },
    });
  });
});

describe("short_answer entry", () => {
  const sa = QUESTION_TYPES.short_answer;

  it("grades via the async LLM eval, never at commit", () => {
    expect(sa.asyncEval).toBe(true);
    expect(sa.gradeAtCommit).toBeUndefined();
  });

  it("answers via answer_text; whitespace-only is not an answer", () => {
    expect(sa.answerField).toBe("answer_text");
    expect(sa.hasAnswer({ answer_text: "  \n ", selected_choice: null })).toBe(false);
    expect(sa.hasAnswer({ answer_text: null, selected_choice: "a" })).toBe(false);
    const cleared = sa.parseDraft({ answer_text: "   " }, { choices: null });
    expect(cleared).toEqual({
      ok: true,
      fields: { answer_text: null, selected_choice: null },
    });
  });

  it("client shaping: no choices; coding editor only for python-coding; min chars scale", () => {
    expect(sa.clientChoices([{ id: "a", text: "1" }])).toBeNull();
    expect(sa.isCoding("python-coding")).toBe(true);
    expect(sa.isCoding("python-core")).toBe(false);
    // 20% of the ideal answer, clamped to [40, 300]; 40 when unknown.
    expect(sa.minAnswerChars(null)).toBe(40);
    expect(sa.minAnswerChars("x".repeat(100))).toBe(40); // 20 -> floor 40
    expect(sa.minAnswerChars("x".repeat(1000))).toBe(200);
    expect(sa.minAnswerChars("x".repeat(10000))).toBe(300); // cap
    expect(sa.displayRank("python-core")).toBe(1);
    expect(sa.displayRank("python-coding")).toBe(2); // coding last
  });

  it("reveal: ideal answer + feedback only when eval is done; failed exposes NO body", () => {
    const q = {
      correct_choice: null,
      explanation: null,
      choice_explanations: null,
      ideal_answer: "model answer",
    };
    const done = sa.reveal(q, { is_correct: null, ai_evaluation: { feedback_markdown: "close!" } }, "done");
    expect(done).toEqual({
      ideal_answer: "model answer",
      ai_evaluation: { feedback_markdown: "close!" },
    });
    for (const status of ["pending", "failed"] as const) {
      const r = sa.reveal(q, { is_correct: null, ai_evaluation: { error: true } }, status);
      expect(r.ai_evaluation).toBeNull();
    }
  });
});
