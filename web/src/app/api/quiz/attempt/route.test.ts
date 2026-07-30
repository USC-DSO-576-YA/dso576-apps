import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// GET /api/quiz/attempt: requireAccount first line; success bodies wear the
// standard { ok: true, … } envelope with the attempt-state fields at the top
// level (it was one of the four bare-JSON stragglers). The rubric guard
// (assertNoNeverClient) runs REAL here — a payload smuggling a rubric would
// fail this suite. The lazy self-heal (healSectionQuiz) runs BEFORE the
// context load: a behind-schedule section's flip refreshes the identity's
// active module; heal failures and preview identities never affect the load.

const requireAccountMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAccount: (req: unknown) => requireAccountMock(req),
}));

const loadQuizContextMock = vi.fn();
const getAttemptStateMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  loadQuizContext: (...a: unknown[]) => loadQuizContextMock(...a),
  getAttemptState: (...a: unknown[]) => getAttemptStateMock(...a),
}));

const healMock = vi.fn();
vi.mock("@/lib/quiz/advance", () => ({
  healSectionQuiz: (...a: unknown[]) => healMock(...a),
}));

import { GET } from "./route";

const IDENTITY = {
  access_code_id: "ac-1",
  account_id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  active_module_id: "mod-3",
  is_preview: false,
};

const STATE = {
  attempt_id: "att-1",
  module: {
    quiz_number: 3,
    label: "Quiz 3 — Loops",
    sample_size: 2,
    expected_samples: 6,
    required_total: 12,
    route_labels: { A: "Trace plain Python" },
  },
  items: [],
};

/** A realistic pre-commit item (no reveal — must carry NO key material). */
function preCommitItem(extra: Record<string, unknown> = {}) {
  return {
    question: {
      id: "q1",
      route: "A",
      title: "Trace it",
      prompt: "What prints?",
      parts: [
        { id: "a", kind: "choice", options: [{ id: "o1", text: "Yes" }] },
      ],
      order_index: 0,
      is_homework: true,
      is_coding: false,
      has_open_parts: false,
      ...extra,
    },
    answers: { a: "o1" },
    is_committed: false,
    reveal: null,
  };
}

function req() {
  return new NextRequest("http://localhost/api/quiz/attempt");
}

beforeEach(() => {
  requireAccountMock.mockReset().mockResolvedValue(IDENTITY);
  loadQuizContextMock
    .mockReset()
    .mockResolvedValue({ attempt: { id: "att-1" }, module: { id: "mod-3" } });
  getAttemptStateMock.mockReset().mockResolvedValue(STATE);
  healMock.mockReset().mockResolvedValue(null); // in sync by default
});

describe("GET /api/quiz/attempt", () => {
  it("401s before any lib call when signed out", async () => {
    requireAccountMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(loadQuizContextMock).not.toHaveBeenCalled();
  });

  it("409 no_active_quiz when the section has no quiz", async () => {
    loadQuizContextMock.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "no_active_quiz" });
  });

  it("returns { ok: true, …state } with the attempt fields at the top level", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ...STATE });
    // In-sync heal: identity flows through unchanged.
    expect(healMock).toHaveBeenCalledWith("mon_wed");
    expect(loadQuizContextMock).toHaveBeenCalledWith(IDENTITY);
  });

  it("lazy self-heal: a behind-schedule flip refreshes the active module before the load", async () => {
    healMock.mockResolvedValue({ from_module_id: "mod-3", to_module_id: "mod-4" });
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(loadQuizContextMock).toHaveBeenCalledWith({ ...IDENTITY, active_module_id: "mod-4" });
    expect(getAttemptStateMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { ...IDENTITY, active_module_id: "mod-4" }
    );
  });

  it("a heal flip is applied only when the identity FOLLOWED the stale module (pins survive)", async () => {
    requireAccountMock.mockResolvedValue({ ...IDENTITY, active_module_id: "mod-9" }); // pinned
    healMock.mockResolvedValue({ from_module_id: "mod-3", to_module_id: "mod-4" });
    await GET(req());
    expect(loadQuizContextMock).toHaveBeenCalledWith({ ...IDENTITY, active_module_id: "mod-9" });
  });

  it("preview identities never trigger a heal", async () => {
    requireAccountMock.mockResolvedValue({ ...IDENTITY, is_preview: true });
    await GET(req());
    expect(healMock).not.toHaveBeenCalled();
  });

  it("a heal failure never breaks the quiz load (logged, then normal 200)", async () => {
    healMock.mockRejectedValue(new Error("db hiccup"));
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ...STATE });
  });
});

describe("outbound guards run REAL (never mocked away)", () => {
  it("a clean pre-commit item passes", async () => {
    getAttemptStateMock.mockResolvedValue({ ...STATE, items: [preCommitItem()] });
    const res = await GET(req());
    expect(res.status).toBe(200);
  });

  it("a PLANTED answer_key in a pre-commit item turns into a 500, never a leak", async () => {
    // Not a mocked guard: this is the real assertNoAnswerKeyPreCommit biting a
    // real payload (plan §11 — the old test suite mocked the lib away).
    getAttemptStateMock.mockResolvedValue({
      ...STATE,
      items: [
        preCommitItem({
          answer_key: { parts: { a: { kind: "choice", correct: "o1" } } },
        }),
      ],
    });
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("o1");
    expect(JSON.stringify(body)).not.toContain("answer_key");
  });

  it("a planted rubric anywhere turns into a 500 (NEVER_CLIENT guard)", async () => {
    getAttemptStateMock.mockResolvedValue({
      ...STATE,
      items: [preCommitItem({ rubric: "SECRET GRADING RUBRIC" })],
    });
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("SECRET");
  });

  it("a committed item's reveal may carry key material (guards stay quiet)", async () => {
    const committed = {
      ...preCommitItem(),
      is_committed: true,
      reveal: {
        parts: {
          a: {
            kind: "choice",
            correct: true,
            correct_option: "o1",
            option_explanations: { o1: "because" },
            explanation: null,
          },
        },
        auto_parts_correct: 1,
        auto_parts_total: 1,
        has_open_parts: false,
        is_correct: true,
        explanation: "walkthrough",
        ai_evaluation: null,
        eval_status: "none",
      },
    };
    getAttemptStateMock.mockResolvedValue({ ...STATE, items: [committed] });
    const res = await GET(req());
    expect(res.status).toBe(200);
  });
});
