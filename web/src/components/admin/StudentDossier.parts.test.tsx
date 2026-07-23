// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DossierQuizItem } from "./StudentDossier";
import type { ClientItem } from "@/lib/quiz/types";

// Parts-era dossier render: DossierQuizItem uses the SAME shared per-part
// reveal components, §4 badge policy (bare Correct only for auto-only), and
// keeps the Re-evaluate affordance for open-part questions only.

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

function item(hybrid: boolean): ClientItem {
  return {
    question: {
      id: "q1",
      route: "A",
      title: "Trace it",
      prompt: "What prints?",
      parts: hybrid
        ? [
            {
              id: "a",
              kind: "choice",
              options: [
                { id: "o1", text: "Yes" },
                { id: "o2", text: "No" },
              ],
            },
            { id: "w", kind: "text", prompt: "Why?" },
          ]
        : [
            {
              id: "a",
              kind: "choice",
              options: [
                { id: "o1", text: "Yes" },
                { id: "o2", text: "No" },
              ],
            },
          ],
    },
    answers: hybrid ? { a: "o2", w: "my why" } : { a: "o2" },
    is_committed: true,
    reveal: {
      parts: {
        a: {
          kind: "choice",
          correct: false,
          correct_option: "o1",
          option_explanations: { o1: "right", o2: "wrong" },
          explanation: null,
        },
        ...(hybrid
          ? { w: { kind: "text" as const, correct: null, model_answer: "Model.", explanation: null } }
          : {}),
      },
      auto_parts_correct: 0,
      auto_parts_total: 1,
      has_open_parts: hybrid,
      is_correct: false,
      explanation: null,
      ai_evaluation: hybrid ? { feedback_markdown: "ai says" } : null,
      eval_status: hybrid ? "done" : "none",
    },
  } as unknown as ClientItem;
}

describe("StudentDossier DossierQuizItem (parts era)", () => {
  it("auto-only: bare Incorrect badge, per-part reveal, NO re-evaluate button", async () => {
    await act(async () =>
      root!.render(
        <DossierQuizItem item={item(false)} n={1} studentId="st1" onEvalDone={() => {}} />
      )
    );
    expect(host!.textContent).toContain("Trace it");
    expect(host!.textContent).toContain("Incorrect");
    expect(host!.textContent).not.toContain("Auto parts");
    // Shared ChoicePart reveal marks the wrong pick.
    expect(host!.querySelector(".choice.incorrect")).not.toBeNull();
    expect(host!.textContent).not.toContain("Re-evaluate");
  });

  it("hybrid: 'Auto parts n/m' badge + Re-evaluate + open-part reveal", async () => {
    await act(async () =>
      root!.render(
        <DossierQuizItem item={item(true)} n={1} studentId="st1" onEvalDone={() => {}} />
      )
    );
    expect(host!.textContent).toContain("Auto parts 0/1");
    expect(host!.textContent).not.toMatch(/\bIncorrect\b/);
    expect(host!.textContent).toContain("Re-evaluate");
    expect(host!.textContent).toContain("my why");
    expect(host!.textContent).toContain("Model.");
    expect(host!.textContent).toContain("ai says");
  });
});
