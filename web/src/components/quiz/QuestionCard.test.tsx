// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import QuestionCard from "./QuestionCard";
import type { ClientItem } from "@/lib/quiz/types";

// The quiz a11y contract (ported from the /class patterns): the MCQ radiogroup
// is labelled BY the question prompt, and on commit the reveal container — a
// polite live region — receives focus so screen readers land on the verdict
// and hear the async AI feedback arrive. Same jsdom harness as useApiGet.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function mcqItem(): ClientItem {
  return {
    question: {
      id: "q1",
      type: "mcq",
      prompt: "Which keyword defines a function in Python?",
      choices: [
        { id: "a", text: "func" },
        { id: "b", text: "def" },
      ],
      order_index: 0,
      is_homework: true,
      is_coding: false,
      inputs_md: null,
      min_answer_chars: 0,
    },
    answer_text: null,
    selected_choice: "b",
    is_committed: false,
    reveal: null,
  };
}

const REVEAL = {
  is_correct: true,
  correct_choice: "b",
  explanation: "def defines a function.",
  choice_explanations: null,
  ideal_answer: null,
  ai_evaluation: null,
  eval_status: "none" as const,
};

// A tiny stateful host: onPatch merges into the item exactly like QuizRunner's
// patchItem does, so committing re-renders QuestionCard with the reveal.
function Host({ item0 }: { item0: ClientItem }) {
  const [item, setItem] = useState(item0);
  return (
    <QuestionCard
      item={item}
      skipConfirm={true}
      setSkipConfirm={() => {}}
      onPatch={(patch) => setItem((prev) => ({ ...prev, ...patch }))}
      setToast={() => {}}
      notify={() => {}}
    />
  );
}

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  fetchMock.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
});

const settle = () => act(async () => {});

describe("QuestionCard a11y", () => {
  it("labels the MCQ radiogroup by the question prompt", async () => {
    await act(async () => root!.render(<Host item0={mcqItem()} />));
    const group = host!.querySelector('[role="radiogroup"]')!;
    const labelId = group.getAttribute("aria-labelledby")!;
    expect(labelId).toBe("quiz-prompt-q1");
    const prompt = host!.querySelector(`#${labelId}`)!;
    expect(prompt.textContent).toContain("Which keyword defines a function");
  });

  it("on commit: the reveal is a polite live region and receives focus", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ reveal: REVEAL }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    await act(async () => root!.render(<Host item0={mcqItem()} />));
    expect(host!.querySelector(".reveal")).toBeNull();

    const commit = [...host!.querySelectorAll("button")].find((b) =>
      b.textContent!.includes("Commit answer")
    )!;
    await act(async () => {
      commit.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await settle();

    const reveal = host!.querySelector(".reveal")!;
    expect(reveal.getAttribute("aria-live")).toBe("polite");
    expect(reveal.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(reveal);
  });
});
