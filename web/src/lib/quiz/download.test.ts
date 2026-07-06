import { describe, it, expect } from "vitest";
import { buildDownloadMarkdown } from "./download";
import type { ClientItem } from "./types";

function mcqItem(committed: boolean): ClientItem {
  return {
    question: {
      id: "q1",
      type: "mcq",
      prompt: "What prints?",
      choices: [
        { id: "a", text: "1" },
        { id: "b", text: "2" },
      ],
      order_index: 0,
      is_homework: true,
      is_coding: false,
      inputs_md: null,
      min_answer_chars: 0,
    },
    answer_text: null,
    selected_choice: "a",
    is_committed: committed,
    reveal: committed
      ? {
          is_correct: false,
          correct_choice: "b",
          explanation: "b is right",
          choice_explanations: { a: "no", b: "yes" },
          ideal_answer: null,
          ai_evaluation: null,
          eval_status: "none",
        }
      : null,
  };
}

function saItem(): ClientItem {
  return {
    question: {
      id: "q2",
      type: "short_answer",
      prompt: "Explain aliasing.",
      choices: null,
      order_index: 1,
      is_homework: true,
      is_coding: false,
      inputs_md: null,
      min_answer_chars: 40,
    },
    answer_text: "they share a reference",
    selected_choice: null,
    is_committed: true,
    reveal: {
      is_correct: null,
      correct_choice: null,
      explanation: null,
      choice_explanations: null,
      ideal_answer: "Both names point at the same object.",
      ai_evaluation: { feedback_markdown: "nice" },
      eval_status: "done",
    },
  };
}

describe("buildDownloadMarkdown (v2)", () => {
  const meta = { studentName: "Ada", moduleSlug: "quiz-01", moduleLabel: "Quiz 1", quizNumber: 1, dateISO: "2026-09-01" };

  it("renders only committed items, with correct/model answers", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [mcqItem(true), saItem()] });
    expect(md).toContain("Quiz 1");
    expect(md).toContain("Correct answer:** (b)");
    expect(md).toContain("Model answer:");
    expect(md).toContain("AI feedback:** nice");
    // per-choice rationale is included (FIX 1)
    expect(md).toContain("_no_");
    expect(md).toContain("_yes_");
  });

  it("skips uncommitted items and shows an empty state when nothing committed", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [mcqItem(false)] });
    expect(md).toContain("haven't committed any questions yet");
    expect(md).not.toContain("Correct answer");
  });

  it("never contains the word rubric (reveal carries no rubric)", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [mcqItem(true), saItem()] });
    expect(md.toLowerCase()).not.toContain("rubric");
  });

  it("default (no markAnswers) does NOT add YOUR_ANSWER markers", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [mcqItem(true), saItem()] });
    expect(md).not.toContain("<YOUR_ANSWER>");
    expect(md).not.toContain("</YOUR_ANSWER>");
  });

  it("markAnswers wraps the student's MCQ choice and short answer in markers", () => {
    const md = buildDownloadMarkdown({
      ...meta,
      items: [mcqItem(true), saItem()],
      markAnswers: true,
    });
    // MCQ: picked choice wrapped, verdict preserved.
    expect(md).toContain("**Your choice:** <YOUR_ANSWER>(a) 1</YOUR_ANSWER> — incorrect ❌");
    // Short answer: body wrapped on its own lines.
    expect(md).toContain("<YOUR_ANSWER>\nthey share a reference\n</YOUR_ANSWER>");
    // The correct/model answers + AI feedback are still present unchanged.
    expect(md).toContain("Correct answer:** (b)");
    expect(md).toContain("Model answer:");
    expect(md).toContain("AI feedback:** nice");
  });

  it("markAnswers marks unanswered items as (not answered) inside markers", () => {
    const unansweredSa: ClientItem = {
      question: {
        id: "q3",
        type: "short_answer",
        prompt: "Explain.",
        choices: null,
        order_index: 2,
        is_homework: true,
        is_coding: false,
        inputs_md: null,
        min_answer_chars: 0,
      },
      answer_text: null,
      selected_choice: null,
      is_committed: true,
      reveal: {
        is_correct: null,
        correct_choice: null,
        explanation: null,
        choice_explanations: null,
        ideal_answer: null,
        ai_evaluation: null,
        eval_status: "none",
      },
    };
    const md = buildDownloadMarkdown({ ...meta, items: [unansweredSa], markAnswers: true });
    expect(md).toContain("<YOUR_ANSWER>\n(not answered)\n</YOUR_ANSWER>");
  });
});
