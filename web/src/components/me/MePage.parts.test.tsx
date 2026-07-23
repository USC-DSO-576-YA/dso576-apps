// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QuizItemView, ClassHistory, type ClassItem } from "./MePage";
import type { ClientItem } from "@/lib/quiz/types";

// Parts-era quiz history render on /me: QuizItemView goes through the SAME
// shared per-part reveal components as /quiz, and the §4 badge policy holds —
// a bare Correct/Incorrect ONLY for auto-only questions, "Auto parts n/m"
// (+ open-part status) for hybrids. Plus the in-class ClassHistory render:
// code-field responses come back as a mono <pre> block (clean copy-out).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
});

function autoOnlyItem(): ClientItem {
  return {
    question: {
      id: "q1",
      route: "A",
      title: "Does it run?",
      prompt: "What prints?",
      parts: [
        {
          id: "a",
          kind: "choice",
          options: [
            { id: "o1", text: "Yes" },
            { id: "o2", text: "No" },
          ],
        },
      ],
      order_index: 0,
      is_homework: true,
      is_coding: false,
      has_open_parts: false,
    },
    answers: { a: "o1" },
    is_committed: true,
    reveal: {
      parts: {
        a: {
          kind: "choice",
          correct: true,
          correct_option: "o1",
          option_explanations: { o1: "yes because", o2: "no because" },
          explanation: null,
        },
      },
      auto_parts_correct: 1,
      auto_parts_total: 1,
      has_open_parts: false,
      is_correct: true,
      explanation: null,
      ai_evaluation: null,
      eval_status: "none",
    },
  };
}

function hybridItem(): ClientItem {
  return {
    question: {
      id: "q2",
      route: "B",
      title: "Trace and justify",
      prompt: "Explain the trace.",
      parts: [
        {
          id: "t",
          kind: "table",
          columns: [{ header: "Name" }, { header: "Value" }],
          rows: [[{ text: "`x`" }, { blank: "x_val" }]],
        },
        { id: "w", kind: "text", prompt: "Why?" },
      ],
      order_index: 1,
      is_homework: false,
      is_coding: false,
      has_open_parts: true,
    },
    answers: { t: { x_val: "99" }, w: "my reasoning" },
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
        w: { kind: "text", correct: null, model_answer: "Model text.", explanation: null },
      },
      auto_parts_correct: 0,
      auto_parts_total: 1,
      has_open_parts: true,
      is_correct: false,
      explanation: "closing walkthrough",
      ai_evaluation: { feedback_markdown: "solid effort" },
      eval_status: "done",
    },
  };
}

describe("MePage QuizItemView (parts-era history)", () => {
  it("auto-only: bare Correct badge + per-option reveal", async () => {
    await act(async () => root!.render(<QuizItemView item={autoOnlyItem()} n={1} />));
    expect(host!.textContent).toContain("Does it run?");
    expect(host!.textContent).toContain("Correct");
    expect(host!.textContent).not.toContain("Auto parts");
    // The shared ChoicePart reveal rendered the rationale.
    expect(host!.textContent).toContain("yes because");
  });

  it("hybrid: 'Auto parts n/m' badge (never bare Correct), parts + AI feedback + walkthrough", async () => {
    await act(async () => root!.render(<QuizItemView item={hybridItem()} n={2} />));
    expect(host!.textContent).toContain("Auto parts 0/1");
    expect(host!.textContent).not.toMatch(/Incorrect/);
    // Shared TablePart reveal: wrong cell shows student value + expected.
    expect(host!.textContent).toContain("99");
    expect(host!.textContent).toContain("→ 10");
    // Shared TextPart reveal: student answer + model answer.
    expect(host!.textContent).toContain("my reasoning");
    expect(host!.textContent).toContain("Model text.");
    expect(host!.textContent).toContain("solid effort");
    expect(host!.textContent).toContain("closing walkthrough");
  });

  it("open-part status chips: pending and failed", async () => {
    const pending = hybridItem();
    pending.reveal = { ...pending.reveal!, eval_status: "pending", ai_evaluation: null };
    await act(async () => root!.render(<QuizItemView item={pending} n={1} />));
    expect(host!.textContent).toContain("AI feedback pending");

    const failed = hybridItem();
    failed.reveal = { ...failed.reveal!, eval_status: "failed", ai_evaluation: null };
    await act(async () => root!.render(<QuizItemView item={failed} n={1} />));
    expect(host!.textContent).toContain("AI feedback failed");
  });
});

describe("MePage ClassHistory (in-class history)", () => {
  const item: ClassItem = {
    session_id: "s1",
    title: "Paper Coding: First Even Number",
    label: null,
    opened_at: "2026-07-07T17:00:00.000Z",
    fields: [
      { id: "why", type: "text", label: "Why?", choices: null },
      { id: "draft", type: "code", label: "Your Python draft", choices: null },
    ],
    responses: { why: "even means x % 2 == 0", draft: "def f(xs):\n    return None" },
    submitted_at: "2026-07-07T17:05:00.000Z",
  };

  it("renders text answers as plain blocks and code answers in a mono <pre> block", async () => {
    await act(async () => root!.render(<ClassHistory items={[item]} />));
    expect(host!.textContent).toContain("even means x % 2 == 0");
    const pre = host!.querySelector("pre.class-code-resp")!;
    expect(pre).not.toBeNull();
    expect(pre.textContent).toBe("def f(xs):\n    return None");
    // The text answer did NOT go through the pre path.
    expect(host!.querySelectorAll("pre.class-code-resp")).toHaveLength(1);
  });

  it("an unanswered code field falls back to the plain '(no answer)' block", async () => {
    const empty = { ...item, responses: { why: "just because" } };
    await act(async () => root!.render(<ClassHistory items={[empty]} />));
    expect(host!.querySelector("pre.class-code-resp")).toBeNull();
    expect(host!.textContent).toContain("(no answer)");
  });
});
