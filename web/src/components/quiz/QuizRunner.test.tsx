// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import QuizRunner from "./QuizRunner";
import type { AttemptState, ClientItem, ItemReveal } from "@/lib/quiz/types";

// The sample-ladder runner (SAMPLE_QUIZZES_PLAN.md, "Student UI"): position
// heading + meter, the TRANSIENT sample-boundary card (this-visit commits
// only — a returning student sees no stale ceremony), the single E-boundary
// celebration that absorbs the check-in ask, and the endgame precedence
// (GenerateMore only on navigation; celebration inside it when the E boundary
// coincides with exhaustion).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function choiceReveal(): ItemReveal {
  return {
    parts: {
      a: {
        kind: "choice",
        correct: true,
        correct_option: "b",
        option_explanations: {},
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
  };
}

function item(orderIndex: number, committed: boolean, requiredTotal: number): ClientItem {
  return {
    question: {
      id: `q${orderIndex}`,
      route: "A",
      title: `Question ${orderIndex}`,
      prompt: `Prompt ${orderIndex}`,
      parts: [
        {
          id: "a",
          kind: "choice",
          options: [
            { id: "a", text: "one" },
            { id: "b", text: "two" },
          ],
        },
      ],
      order_index: orderIndex,
      is_homework: orderIndex < requiredTotal,
      is_coding: false,
      has_open_parts: false,
    },
    answers: { a: "b" }, // pre-answered so Commit is enabled
    is_committed: committed,
    reveal: committed ? choiceReveal() : null,
  };
}

/** S=2, E_eff=2, R=4; first `committed` items committed sequentially. */
function attempt(poolSize: number, committed: number): AttemptState {
  const R = Math.min(4, poolSize);
  return {
    handle: "S-ADA234",
    section_id: "MW",
    module: {
      slug: "quiz-01",
      label: "Quiz 1 — Python Warm-up",
      description: null,
      quiz_number: 1,
      sample_size: 2,
      expected_samples: 2,
      required_total: R,
      route_labels: { A: "Expression reduction" },
    },
    items: Array.from({ length: poolSize }, (_, i) => item(i, i < committed, R)),
    homework_committed: Math.min(committed, R),
    pool_committed: committed,
    pool_size: poolSize,
  };
}

function Host({ initial }: { initial: AttemptState }) {
  const [state, setState] = useState<AttemptState | null>(initial);
  return state ? (
    <QuizRunner state={state} setState={setState} setToast={() => {}} notify={() => {}} />
  ) : null;
}

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: unknown) => {
    if (url === "/api/quiz/commit") {
      return new Response(JSON.stringify({ reveal: choiceReveal() }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
});

const settle = () => act(async () => {});

function button(label: string): HTMLButtonElement {
  const b = [...host!.querySelectorAll("button")].find((x) =>
    x.textContent!.includes(label)
  );
  if (!b) throw new Error(`no button containing "${label}"`);
  return b;
}

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle();
}

/** Commit the current question (confirm flow: Commit answer → Yes, commit). */
async function commitCurrent() {
  await click(button("Commit answer"));
  await click(button("Yes, commit"));
}

describe("QuizRunner header + meter (templated on E_eff)", () => {
  it("fresh attempt: signpost, position heading, in-progress meter", async () => {
    await act(async () => root!.render(<Host initial={attempt(6, 0)} />));
    const text = host!.textContent ?? "";
    expect(text).toContain(
      "2 sample quizzes each week — completing all 2 counts for participation. More are available after."
    );
    // The honor statement (syllabus/handout rule) sits under the signpost.
    expect(text).toContain(
      "Typed by hand, no pasting, and on your honour without AI — this is your training for the in-class quiz. Tutoring with your agent outside the quiz is separate, and encouraged."
    );
    expect(host!.querySelector("h2")!.textContent).toBe(
      "Sample quiz 1 of 2 · Question 1 of 2"
    );
    const meter = host!.querySelector('[role="progressbar"]')!;
    expect(meter.getAttribute("aria-valuemax")).toBe("2");
    expect(meter.getAttribute("aria-valuetext")).toBe(
      "Sample quizzes: 0 of 2 · sample 1 in progress (question 1 of 2)"
    );
    // The route label lives in the pill row now — no standalone route header.
    expect(text).toContain("A · Expression reduction");
    expect(host!.querySelector("p.route-header")).toBeNull();
  });

  it("returning student lands on the next uncommitted question, NO stale ceremony", async () => {
    await act(async () => root!.render(<Host initial={attempt(6, 2)} />));
    expect(host!.querySelector("h2")!.textContent).toBe(
      "Sample quiz 2 of 2 · Question 1 of 2"
    );
    expect(host!.textContent).not.toContain("complete ✓");
    expect(host!.textContent).toContain("Sample quizzes: 1 of 2");
  });

  it("extras: '(extra)' heading and the same in-progress sub-state past E_eff", async () => {
    await act(async () => root!.render(<Host initial={attempt(6, 4)} />));
    expect(host!.querySelector("h2")!.textContent).toBe(
      "Sample quiz 3 (extra) · Question 1 of 2"
    );
    const meter = host!.querySelector('[role="progressbar"]')!;
    expect(meter.getAttribute("aria-valuetext")).toBe(
      "Sample quizzes: 2 of 2 ✓ · sample 3 (extra) in progress (question 1 of 2)"
    );
    // ONE quiet steady-state line, not stacked duplicates.
    const quiet = (host!.textContent!.match(/recorded for participation/g) ?? []).length;
    expect(quiet).toBe(1);
  });

  it("mid-extra-sample: the meter tracks the half-done extra (the QA case)", async () => {
    // 5 committed = E done + 1 of extra sample 3's 2 questions.
    await act(async () => root!.render(<Host initial={attempt(6, 5)} />));
    const meter = host!.querySelector('[role="progressbar"]')!;
    expect(meter.getAttribute("aria-valuetext")).toBe(
      "Sample quizzes: 2 of 2 ✓ · sample 3 (extra) in progress (question 2 of 2)"
    );
    expect(host!.textContent).toContain(
      "Sample quizzes: 2 of 2 ✓ · sample 3 (extra) in progress (question 2 of 2)"
    );
  });

  it("extras done + mid-next: chip and in-progress fragment together", async () => {
    // Pool 8: E done + extra sample 3 done + 1 of extra sample 4.
    await act(async () => root!.render(<Host initial={attempt(8, 7)} />));
    const meter = host!.querySelector('[role="progressbar"]')!;
    expect(meter.getAttribute("aria-valuetext")).toBe(
      "Sample quizzes: 2 of 2 ✓ · +1 extra done · sample 4 (extra) in progress (question 2 of 2)"
    );
  });
});

describe("QuizRunner sample boundary (transient, this-visit commits)", () => {
  it("committing a sample's last question shows the boundary card below the reveal", async () => {
    await act(async () => root!.render(<Host initial={attempt(6, 1)} />));
    await commitCurrent();

    // Reveal stays visible; boundary card replaces the Next card.
    expect(host!.querySelector(".reveal")).not.toBeNull();
    expect(host!.textContent).toContain("Sample quiz 1 complete ✓");
    const start = button("Start sample quiz 2 →");

    await click(start);
    expect(host!.textContent).not.toContain("Sample quiz 1 complete ✓");
    expect(host!.querySelector("h2")!.textContent).toBe(
      "Sample quiz 2 of 2 · Question 1 of 2"
    );
  });

  it("mid-sample commit shows the plain Next button, no boundary card", async () => {
    await act(async () => root!.render(<Host initial={attempt(6, 0)} />));
    await commitCurrent();
    expect(host!.textContent).not.toContain("complete ✓");
    expect(button("Next →").disabled).toBe(false);
  });

  it("E boundary: the single celebration absorbs the check-in ask", async () => {
    await act(async () => root!.render(<Host initial={attempt(6, 3)} />));
    await commitCurrent();

    expect(host!.textContent).toContain(
      "All 2 sample quizzes done — recorded for participation ✓. Everything past this point is optional extra practice."
    );
    const checkin = host!.querySelector('a[href="/me#checkin"]');
    expect(checkin).not.toBeNull();
    // The celebration is the one loud instance — the quiet line waits.
    const mentions = (host!.textContent!.match(/recorded for participation/g) ?? []).length;
    expect(mentions).toBe(1);

    await click(button("Start sample quiz 3 →"));
    expect(host!.querySelector("h2")!.textContent).toBe(
      "Sample quiz 3 (extra) · Question 1 of 2"
    );
    // Ceremony gone; the quiet steady-state line takes over.
    expect(host!.querySelector('a[href="/me#checkin"]')).toBeNull();
    expect(host!.textContent).toContain(
      "All 2 sample quizzes done ✓ — recorded for participation."
    );
  });
});

describe("QuizRunner endgame precedence", () => {
  it("a commit that exhausts the pool keeps the reveal; GenerateMore only on navigation", async () => {
    // Pool 4 = S×E: the E boundary coincides with exhaustion.
    await act(async () => root!.render(<Host initial={attempt(4, 3)} />));
    await commitCurrent();

    // Runner still showing (reveal + boundary card), NOT the endgame card.
    expect(host!.querySelector(".reveal")).not.toBeNull();
    expect(host!.querySelector(".generate-more")).toBeNull();
    expect(host!.textContent).toContain("Sample quiz 2 complete ✓");

    await click(button("Continue →"));
    // Navigation lands on GenerateMore, celebration line INSIDE it.
    expect(host!.querySelector(".generate-more")).not.toBeNull();
    expect(host!.textContent).toContain("Sample quizzes complete — copying allowed here");
    expect(host!.textContent).toContain(
      "All 2 sample quizzes done — recorded for participation ✓"
    );
    expect(host!.querySelector('a[href="/me#checkin"]')).not.toBeNull();
  });

  it("landing on an already-exhausted attempt goes straight to GenerateMore, uncelebrated", async () => {
    await act(async () => root!.render(<Host initial={attempt(4, 4)} />));
    expect(host!.querySelector(".generate-more")).not.toBeNull();
    expect(host!.textContent).not.toContain("recorded for participation");
  });
});
