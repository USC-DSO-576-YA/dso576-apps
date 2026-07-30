// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import QuestionCard from "./QuestionCard";
import type { ClientItem, ItemReveal } from "@/lib/quiz/types";

// QuestionCard, parts edition: the a11y contract (a lone choice part's
// radiogroup is labelled BY the question prompt; on commit the reveal — a
// polite live region — receives focus), the multi-part commit flow (gate over
// EVERY part, partial-map autosave, per-part reveal render), and the
// persistent commit-failure affordance.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function choiceItem(): ClientItem {
  return {
    question: {
      id: "q1",
      route: "A",
      title: "Function keywords",
      prompt: "Which keyword defines a function in Python?",
      parts: [
        {
          id: "a",
          kind: "choice",
          options: [
            { id: "a", text: "func" },
            { id: "b", text: "def" },
          ],
        },
      ],
      order_index: 0,
      is_homework: true,
      is_coding: false,
      has_open_parts: false,
    },
    answers: { a: "b" },
    is_committed: false,
    reveal: null,
  };
}

const CHOICE_REVEAL: ItemReveal = {
  parts: {
    a: {
      kind: "choice",
      correct: true,
      correct_option: "b",
      option_explanations: { a: "no", b: "def defines a function." },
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

/** choice + table + text hybrid for the multi-part commit test. */
function hybridItem(): ClientItem {
  return {
    question: {
      id: "q2",
      route: "B",
      title: "Trace and justify",
      prompt: "Explain the trace.",
      parts: [
        {
          id: "a",
          kind: "choice",
          options: [
            { id: "o1", text: "Yes" },
            { id: "o2", text: "No" },
          ],
        },
        {
          id: "t",
          kind: "table",
          columns: [{ header: "Name" }, { header: "Value" }],
          rows: [
            [{ text: "`x`" }, { blank: "x_val" }],
            [{ text: "`y`" }, { blank: "y_val" }],
          ],
        },
        { id: "w", kind: "text", prompt: "Why?", min_chars: 3 },
      ],
      order_index: 1,
      is_homework: true,
      is_coding: false,
      has_open_parts: true,
    },
    answers: {},
    is_committed: false,
    reveal: null,
  };
}

const HYBRID_REVEAL: ItemReveal = {
  parts: {
    a: {
      kind: "choice",
      correct: true,
      correct_option: "o1",
      option_explanations: { o1: "right", o2: "wrong" },
      explanation: null,
    },
    t: {
      kind: "table",
      correct: false,
      cells: { x_val: true, y_val: false },
      expected: { x_val: "10", y_val: "20" },
      explanation: null,
    },
    w: { kind: "text", correct: null, model_answer: "Because.", explanation: null },
  },
  auto_parts_correct: 1,
  auto_parts_total: 2,
  has_open_parts: true,
  is_correct: false,
  explanation: "walkthrough",
  ai_evaluation: null,
  eval_status: "pending",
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

function okJson(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

const clickCommit = async () => {
  const commit = [...host!.querySelectorAll("button")].find((b) =>
    b.textContent!.includes("Commit answer")
  )!;
  await act(async () => {
    commit.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle();
};

describe("QuestionCard free-text notice (plan §4.7)", () => {
  it("shows the shared free-text notice for an open-part question", async () => {
    await act(async () => root!.render(<Host item0={hybridItem()} />));
    expect(host!.querySelector(".freetext-notice")).not.toBeNull();
    expect(host!.textContent).toContain("Don’t put your name or personal details");
  });

  it("does NOT show it for an auto-only question (nothing to type)", async () => {
    await act(async () => root!.render(<Host item0={choiceItem()} />));
    expect(host!.querySelector(".freetext-notice")).toBeNull();
  });
});

describe("QuestionCard route pill (sample-quizzes plan: route header demoted)", () => {
  it("renders the route label in the pill row when provided", async () => {
    await act(async () =>
      root!.render(
        <QuestionCard
          item={choiceItem()}
          routeLabel="Expression reduction"
          skipConfirm={true}
          setSkipConfirm={() => {}}
          onPatch={() => {}}
          setToast={() => {}}
          notify={() => {}}
        />
      )
    );
    const pills = [...host!.querySelectorAll(".pill")].map((p) => p.textContent);
    expect(pills).toContain("A · Expression reduction");
  });

  it("omits the route pill when no label exists", async () => {
    await act(async () => root!.render(<Host item0={choiceItem()} />));
    expect(host!.querySelectorAll(".pill")).toHaveLength(1);
  });
});

describe("QuestionCard a11y", () => {
  it("labels a lone choice part's radiogroup by the question prompt", async () => {
    await act(async () => root!.render(<Host item0={choiceItem()} />));
    const group = host!.querySelector('[role="radiogroup"]')!;
    const labelId = group.getAttribute("aria-labelledby")!;
    expect(labelId).toBe("quiz-prompt-q1");
    const prompt = host!.querySelector(`#${labelId}`)!;
    expect(prompt.textContent).toContain("Which keyword defines a function");
  });

  it("on commit: the reveal is a polite live region and receives focus", async () => {
    fetchMock.mockResolvedValueOnce(okJson({ reveal: CHOICE_REVEAL }));
    await act(async () => root!.render(<Host item0={choiceItem()} />));
    expect(host!.querySelector(".reveal")).toBeNull();

    await clickCommit();

    const reveal = host!.querySelector(".reveal")!;
    expect(reveal.getAttribute("aria-live")).toBe("polite");
    expect(reveal.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(reveal);
  });
});

describe("QuestionCard multi-part flow", () => {
  it("gates commit on EVERY part; shows the title and empty-cell warning", async () => {
    // Autosaves succeed throughout; commit returns the hybrid reveal.
    let commitBody: unknown = null;
    fetchMock.mockImplementation(async (url: unknown, init?: RequestInit) => {
      if (url === "/api/quiz/commit") {
        commitBody = JSON.parse(String(init?.body));
        return okJson({ reveal: HYBRID_REVEAL });
      }
      if (String(url).startsWith("/api/quiz/evaluation")) {
        // The post-commit poll (fires on a 2s timer, usually after the test).
        return okJson({
          reveal: {
            ...HYBRID_REVEAL,
            eval_status: "done",
            ai_evaluation: { feedback_markdown: "AI feedback here" },
          },
        });
      }
      return okJson({ ok: true, saved_at: "now" });
    });
    await act(async () => root!.render(<Host item0={hybridItem()} />));
    expect(host!.textContent).toContain("Trace and justify"); // title heading

    const commitBtn = [...host!.querySelectorAll("button")].find((b) =>
      b.textContent!.includes("Commit answer")
    )!;
    expect(commitBtn.disabled).toBe(true); // nothing answered yet

    // Answer the choice part.
    const radio = host!.querySelectorAll('input[type="radio"]')[0];
    await act(async () => {
      (radio as HTMLInputElement).click();
    });
    expect(commitBtn.disabled).toBe(true); // table + text still unanswered

    // Fill ONE of two table cells (soft gate: that's enough to count as
    // attempted) — the empty-cell warning should appear once fully answered.
    const cell = host!.querySelector('input[aria-label="Answer for x_val"]')! as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )!.set!;
      setter.call(cell, "10");
      cell.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(commitBtn.disabled).toBe(true); // text part below min_chars

    // Type the justification (>= min_chars 3).
    const ta = host!.querySelector("textarea")! as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value"
      )!.set!;
      setter.call(ta, "because");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(commitBtn.disabled).toBe(false); // soft-complete: every part attempted
    expect(host!.textContent).toContain("1 cell still empty"); // y_val

    // Commit: the flush + commit round-trips, then the per-part reveal renders.
    await clickCommit();

    expect(commitBody).toEqual({ question_id: "q2" });
    const reveal = host!.querySelector(".reveal")!;
    // Hybrid: NO bare Correct badge — the auto-parts fraction instead (§4).
    expect(reveal.textContent).toContain("Auto-graded parts: 1/2 correct");
    expect(reveal.textContent).not.toContain("Incorrect ✗");
    // Per-part reveal marks: expected value on the wrong/empty cell.
    expect(reveal.textContent).toContain("→ 20");
    // Open part: model answer + pending AI feedback state.
    expect(reveal.textContent).toContain("Because.");
    expect(reveal.textContent).toContain("Checking your answer…");
    // Question-level walkthrough.
    expect(reveal.textContent).toContain("walkthrough");
  });

  it("autosaves the changed part as a PARTIAL map", async () => {
    fetchMock.mockResolvedValue(okJson({ ok: true, saved_at: "now" }));
    await act(async () => root!.render(<Host item0={hybridItem()} />));
    const radio = host!.querySelectorAll('input[type="radio"]')[1];
    await act(async () => {
      (radio as HTMLInputElement).click();
    });
    await settle();
    const call = fetchMock.mock.calls.find((c) => c[0] === "/api/quiz/response")!;
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({
      question_id: "q2",
      answers: { a: "o2" }, // ONLY the changed part rides along
    });
  });
});

/** A lone multi_select part — the pick kind whose rapid clicks raced. */
function multiSelectItem(): ClientItem {
  return {
    question: {
      id: "q3",
      route: "A",
      title: "Pick two",
      prompt: "Which of these are true?",
      parts: [
        {
          id: "m",
          kind: "multi_select",
          options: [
            { id: "o1", text: "First" },
            { id: "o2", text: "Second" },
            { id: "o3", text: "Third" },
          ],
          select_count: 2,
        },
      ],
      order_index: 0,
      is_homework: true,
      is_coding: false,
      has_open_parts: false,
    },
    answers: {},
    is_committed: false,
    reveal: null,
  };
}

function deferred() {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { promise, resolve };
}

describe("QuestionCard draft-save serialization (prod data-loss race)", () => {
  it("serializes rapid pick saves: the 2nd POST waits for the 1st, so the last value wins", async () => {
    // Two rapid checkbox clicks used to fire two CONCURRENT POSTs; landing out
    // of order left the server holding the stale singleton. Serialized, the
    // second save is not even ISSUED until the first resolves — order on the
    // wire IS click order, whatever the network does.
    const gates: Array<ReturnType<typeof deferred>> = [];
    const responseBodies: unknown[] = [];
    fetchMock.mockImplementation(async (url: unknown, init?: RequestInit) => {
      if (url === "/api/quiz/response") {
        responseBodies.push(JSON.parse(String(init?.body)));
        const gate = deferred();
        gates.push(gate);
        return gate.promise; // resolved manually by the test
      }
      return okJson({ ok: true });
    });
    await act(async () => root!.render(<Host item0={multiSelectItem()} />));
    const boxes = host!.querySelectorAll('input[type="checkbox"]');

    // Two rapid clicks. The first save's response is still pending (gated)
    // when the second click lands — the exact prod race window.
    await act(async () => {
      (boxes[0] as HTMLInputElement).click();
    });
    await act(async () => {
      (boxes[2] as HTMLInputElement).click();
    });
    await settle();

    // Only the FIRST save is on the wire; the second is queued behind it.
    expect(responseBodies).toEqual([{ question_id: "q3", answers: { m: ["o1"] } }]);

    // First save resolves (late — the "slow" response) → the queued save goes
    // out carrying the LATEST merged value. That is the server's final state.
    await act(async () => {
      gates[0].resolve(okJson({ ok: true, saved_at: "now" }));
    });
    await settle();
    expect(responseBodies).toEqual([
      { question_id: "q3", answers: { m: ["o1"] } },
      { question_id: "q3", answers: { m: ["o1", "o3"] } },
    ]);

    await act(async () => {
      gates[1].resolve(okJson({ ok: true, saved_at: "now" }));
    });
    await settle();
    expect(host!.textContent).toContain("Saved");
  });

  it("commit awaits the in-flight save before POSTing /api/quiz/commit", async () => {
    const gate = deferred();
    const calls: string[] = [];
    fetchMock.mockImplementation(async (url: unknown) => {
      calls.push(String(url));
      if (url === "/api/quiz/response") return gate.promise;
      if (url === "/api/quiz/commit") return okJson({ reveal: CHOICE_REVEAL });
      return okJson({ ok: true });
    });
    await act(async () => root!.render(<Host item0={choiceItem()} />));

    // A pick save goes in flight (unresolved), then commit is clicked.
    const radio = host!.querySelectorAll('input[type="radio"]')[0];
    await act(async () => {
      (radio as HTMLInputElement).click();
    });
    await clickCommit();

    // Commit must NOT have raced past the unfinished draft save — the server
    // would grade a stale draft.
    expect(calls).toContain("/api/quiz/response");
    expect(calls).not.toContain("/api/quiz/commit");
    expect(host!.querySelector(".reveal")).toBeNull();

    // Save lands → commit proceeds and the reveal renders.
    await act(async () => {
      gate.resolve(okJson({ ok: true, saved_at: "now" }));
    });
    await settle();
    expect(calls).toContain("/api/quiz/commit");
    expect(calls.indexOf("/api/quiz/commit")).toBeGreaterThan(calls.indexOf("/api/quiz/response"));
    expect(host!.querySelector(".reveal")).not.toBeNull();
  });
});

describe("QuestionCard commit failure", () => {
  it("shows a persistent inline error that survives until a retry succeeds", async () => {
    // App-level JSON error (fetchRetry hands 4xx JSON straight back — no backoff).
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "bad_request" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    );
    await act(async () => root!.render(<Host item0={choiceItem()} />));
    await clickCommit();

    // Persistent inline error next to the Commit button, with a Retry action —
    // the question must NOT sit there looking committable after a failure.
    const err = host!.querySelector('p.error[role="alert"]')!;
    expect(err).not.toBeNull();
    expect(err.textContent).toContain("Commit didn’t go through");
    const retry = [...err.querySelectorAll("button")].find((b) =>
      b.textContent!.includes("Retry")
    )!;
    expect(retry).toBeTruthy();
    expect(host!.querySelector(".reveal")).toBeNull();

    // Retry succeeds → the error clears and the reveal renders.
    fetchMock.mockResolvedValueOnce(okJson({ reveal: CHOICE_REVEAL }));
    await act(async () => {
      retry.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await settle();
    expect(host!.querySelector('p.error[role="alert"]')).toBeNull();
    expect(host!.querySelector(".reveal")).not.toBeNull();
  });
});
