import { describe, it, expect } from "vitest";
import { buildDownloadMarkdown, renderRevealItem } from "./download";
import type { ClientItem } from "./types";

// Download markdown (parts model): committed items only, every part rendered
// via the registry renderMd seam (keys reconstructed from the reveal — exactly
// the material a committed item already exposes), rubric unreachable, and the
// admin markAnswers wrapper.

function choiceItem(committed: boolean): ClientItem {
  return {
    question: {
      id: "q1",
      route: "A",
      title: "Which keyword defines a function?",
      prompt: "What prints?",
      parts: [
        {
          id: "a",
          kind: "choice",
          options: [
            { id: "a", text: "1" },
            { id: "b", text: "2" },
          ],
        },
      ],
      order_index: 0,
      is_homework: true,
      is_coding: false,
      has_open_parts: false,
    },
    answers: { a: "a" },
    is_committed: committed,
    reveal: committed
      ? {
          parts: {
            a: {
              kind: "choice",
              correct: false,
              correct_option: "b",
              option_explanations: { a: "no", b: "yes" },
              explanation: "b is right",
            },
          },
          auto_parts_correct: 0,
          auto_parts_total: 1,
          has_open_parts: false,
          is_correct: false,
          explanation: null,
          ai_evaluation: null,
          eval_status: "none",
        }
      : null,
  };
}

function hybridItem(): ClientItem {
  return {
    question: {
      id: "q2",
      route: "B",
      title: "Trace and justify",
      prompt: "Explain aliasing.",
      parts: [
        {
          id: "t",
          kind: "table",
          columns: [{ header: "Name" }, { header: "Value", align: "right" }],
          rows: [[{ text: "`x`" }, { blank: "x_val" }]],
        },
        { id: "w", kind: "text", prompt: "Why?", min_chars: 5 },
      ],
      order_index: 1,
      is_homework: true,
      is_coding: false,
      has_open_parts: true,
    },
    answers: { t: { x_val: "99" }, w: "they share a reference" },
    is_committed: true,
    reveal: {
      parts: {
        t: {
          kind: "table",
          correct: false,
          cells: { x_val: false },
          expected: { x_val: "10" },
          explanation: null,
        },
        w: {
          kind: "text",
          correct: null,
          model_answer: "Both names point at the same object.",
          explanation: null,
        },
      },
      auto_parts_correct: 0,
      auto_parts_total: 1,
      has_open_parts: true,
      is_correct: false,
      explanation: "One object, two names.",
      ai_evaluation: { feedback_markdown: "nice" },
      eval_status: "done",
    },
  };
}

const meta = {
  handle: "S-ADA234",
  moduleSlug: "quiz-01",
  moduleLabel: "Quiz 1",
  quizNumber: 1,
  dateISO: "2026-09-01",
};

describe("buildDownloadMarkdown (parts model)", () => {
  it("renders only committed items, per part via the registry seam", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [choiceItem(true), hybridItem()] });
    expect(md).toContain("Quiz 1");
    // Choice: renderMd marks correct + the student's pick, plus rationales.
    expect(md).toContain("- 2 _(correct)_");
    expect(md).toContain("- 1 _(your answer)_");
    expect(md).toContain("**Why:** b is right");
    // Table: the student's wrong cell shows the expected value.
    expect(md).toContain("| `x` | 99 (expected: 10) |");
    // Open part: student answer + model answer + AI feedback + walkthrough.
    expect(md).toContain("they share a reference");
    expect(md).toContain("**Model answer:**");
    expect(md).toContain("Both names point at the same object.");
    expect(md).toContain("**AI feedback:** nice");
    expect(md).toContain("**Walkthrough:** One object, two names.");
    // Multi-part items name their parts; auto summary present.
    expect(md).toContain("**Part t — Table**");
    expect(md).toContain("**Part w — Short answer**");
    expect(md).toContain("**Auto-graded parts:** 0/1 correct");
    // Titles head each block.
    expect(md).toContain("### 1. Which keyword defines a function? (Multiple choice)");
    expect(md).toContain("### 2. Trace and justify (Multi-part)");
  });

  it("skips uncommitted items and shows an empty state when nothing committed", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [choiceItem(false)] });
    expect(md).toContain("haven't committed any questions yet");
    expect(md).not.toContain("_(correct)_");
  });

  it("never contains the word rubric (reveal carries no rubric)", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [choiceItem(true), hybridItem()] });
    expect(md.toLowerCase()).not.toContain("rubric");
  });

  it("default (no markAnswers) does NOT add YOUR_ANSWER markers", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [choiceItem(true), hybridItem()] });
    expect(md).not.toContain("<YOUR_ANSWER>");
    expect(md).not.toContain("</YOUR_ANSWER>");
  });

  it("markAnswers wraps every part's answer in markers", () => {
    const md = buildDownloadMarkdown({
      ...meta,
      items: [choiceItem(true), hybridItem()],
      markAnswers: true,
    });
    expect(md).toContain("<YOUR_ANSWER>\n(a) 1\n</YOUR_ANSWER>");
    expect(md).toContain("[part t]\nx_val: 99\n[part w]\nthey share a reference");
    // The correct/model answers + AI feedback are still present unchanged.
    expect(md).toContain("- 2 _(correct)_");
    expect(md).toContain("**AI feedback:** nice");
  });

  it("markAnswers marks unanswered items as (not answered) inside markers", () => {
    const it2 = choiceItem(true);
    it2.answers = {};
    const md = buildDownloadMarkdown({ ...meta, items: [it2], markAnswers: true });
    expect(md).toContain("<YOUR_ANSWER>\n(not answered)\n</YOUR_ANSWER>");
  });

  it("renderRevealItem block is cache-reusable (heading number fixed up)", () => {
    const block = renderRevealItem(choiceItem(true), 0);
    const cache = new Map([["q1", block]]);
    const md = buildDownloadMarkdown({ ...meta, items: [choiceItem(true)] }, cache);
    expect(md).toContain("### 1. Which keyword defines a function?");
  });
});

describe("buildDownloadMarkdown grouped by sample (SAMPLE_QUIZZES_PLAN.md)", () => {
  /** A third committed item in sample 2 (order 2), past R → extra. */
  function extraItem(): ClientItem {
    const it = choiceItem(true);
    it.question = { ...it.question, id: "q3", order_index: 2, is_homework: false };
    return it;
  }

  it("titles the doc 'Sample quizzes' and groups under '## Sample quiz k'", () => {
    const md = buildDownloadMarkdown({
      ...meta,
      items: [choiceItem(true), hybridItem(), extraItem()],
      sampleSize: 2,
    });
    expect(md).toContain("# Quiz 1 — Sample quizzes");
    expect(md).toContain("## Sample quiz 1");
    // A whole sample past R is marked extra (samples never straddle R).
    expect(md).toContain("## Sample quiz 2 (extra)");
    // Numbering WITHIN the sample: "Sample k · Qj".
    expect(md).toContain(
      "### Sample 1 · Q1 — Which keyword defines a function? (Multiple choice)"
    );
    expect(md).toContain("### Sample 1 · Q2 — Trace and justify (Multi-part)");
    expect(md).toContain(
      "### Sample 2 · Q1 — Which keyword defines a function? (Multiple choice)"
    );
    // No flat numbering left over.
    expect(md).not.toMatch(/^### \d+\./m);
  });

  it("reuses cached blocks with the per-sample heading fixed up (O(1) fixup)", () => {
    const block = renderRevealItem(hybridItem(), 0); // cached with placeholder n
    const cache = new Map([["q2", block]]);
    const md = buildDownloadMarkdown(
      { ...meta, items: [choiceItem(true), hybridItem()], sampleSize: 2 },
      cache
    );
    expect(md).toContain("### Sample 1 · Q2 — Trace and justify (Multi-part)");
    expect(md).not.toContain("### 0.");
  });

  it("no sampleSize → the flat legacy numbering is unchanged", () => {
    const md = buildDownloadMarkdown({ ...meta, items: [choiceItem(true), hybridItem()] });
    expect(md).toContain("### 1. Which keyword defines a function? (Multiple choice)");
    expect(md).not.toContain("## Sample quiz");
  });
});
