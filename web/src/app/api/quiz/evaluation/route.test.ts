import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// /api/quiz/evaluation route tests: requireStudent first, the GET poll's two
// self-heal kicks (still-pending re-eval; failed-eval auto-retry via
// retryFailedEvaluation), and the POST manual retry carrying the attempts
// count into evaluateItem. All lib functions mocked — no DB, no OpenRouter.

const afterMock = vi.fn();
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (fn: () => unknown) => afterMock(fn) };
});

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const loadQuizContextMock = vi.fn();
const getItemRevealMock = vi.fn();
const evaluateItemMock = vi.fn();
const clearFailedEvaluationMock = vi.fn();
const retryFailedEvaluationMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  loadQuizContext: (...a: unknown[]) => loadQuizContextMock(...a),
  getItemReveal: (...a: unknown[]) => getItemRevealMock(...a),
  evaluateItem: (...a: unknown[]) => evaluateItemMock(...a),
  clearFailedEvaluation: (...a: unknown[]) => clearFailedEvaluationMock(...a),
  retryFailedEvaluation: (...a: unknown[]) => retryFailedEvaluationMock(...a),
}));

import { GET, POST } from "./route";

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}
function post(body: unknown) {
  return new NextRequest("http://localhost/api/quiz/evaluation", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

/** Run every task queued through after() (the route fires them post-response). */
async function flushAfter() {
  for (const [fn] of afterMock.mock.calls) await (fn as () => Promise<void>)();
}

const REVEAL_BASE = {
  parts: {
    a: { kind: "text", correct: null, model_answer: "the model answer", explanation: null },
  },
  auto_parts_correct: 0,
  auto_parts_total: 0,
  has_open_parts: true,
  is_correct: null,
  explanation: null,
  ai_evaluation: null,
};

beforeEach(() => {
  afterMock.mockReset();
  requireStudentMock.mockReset().mockResolvedValue({ student_id: "st1" });
  loadQuizContextMock.mockReset().mockResolvedValue({ attempt: { id: "at1" } });
  getItemRevealMock.mockReset();
  evaluateItemMock.mockReset().mockResolvedValue(undefined);
  clearFailedEvaluationMock.mockReset().mockResolvedValue({ cleared: false, priorAttempts: 0 });
  retryFailedEvaluationMock.mockReset().mockResolvedValue(undefined);
});

describe("requireStudent is the first line", () => {
  it("signed out → 401, nothing else runs", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const responses = await Promise.all([
      GET(get("/api/quiz/evaluation?question_id=q2")),
      POST(post({ question_id: "q2" })),
    ]);
    for (const r of responses) expect(r.status).toBe(401);
    expect(loadQuizContextMock).not.toHaveBeenCalled();
    expect(evaluateItemMock).not.toHaveBeenCalled();
  });
});

describe("GET poll self-heal", () => {
  it("still-pending → re-kicks evaluateItem via after()", async () => {
    getItemRevealMock.mockResolvedValue({ ...REVEAL_BASE, eval_status: "pending" });
    const r = await GET(get("/api/quiz/evaluation?question_id=q2"));
    expect(r.status).toBe(200);
    expect(afterMock).toHaveBeenCalledTimes(1);
    await flushAfter();
    expect(evaluateItemMock).toHaveBeenCalledWith("at1", "q2");
    expect(retryFailedEvaluationMock).not.toHaveBeenCalled();
  });

  it("failed → kicks retryFailedEvaluation via after() (policy + guarded clear live in the lib)", async () => {
    getItemRevealMock.mockResolvedValue({ ...REVEAL_BASE, eval_status: "failed" });
    const r = await GET(get("/api/quiz/evaluation?question_id=q2"));
    expect(r.status).toBe(200);
    const body = await r.json();
    // Only the status reaches the student — no failure internals.
    expect(body.reveal.eval_status).toBe("failed");
    expect(body.reveal.ai_evaluation).toBeNull();
    expect(JSON.stringify(body)).not.toContain("attempts");
    expect(JSON.stringify(body)).not.toContain("message");
    await flushAfter();
    expect(retryFailedEvaluationMock).toHaveBeenCalledWith("at1", "q2");
    expect(evaluateItemMock).not.toHaveBeenCalled();
  });

  it("done → no kick at all", async () => {
    getItemRevealMock.mockResolvedValue({
      ...REVEAL_BASE,
      ai_evaluation: { feedback_markdown: "good" },
      eval_status: "done",
    });
    const r = await GET(get("/api/quiz/evaluation?question_id=q2"));
    expect(r.status).toBe(200);
    expect(afterMock).not.toHaveBeenCalled();
  });

  it("missing question_id → 400; unknown item → 404", async () => {
    expect((await GET(get("/api/quiz/evaluation"))).status).toBe(400);
    getItemRevealMock.mockResolvedValue(null);
    expect((await GET(get("/api/quiz/evaluation?question_id=ghost"))).status).toBe(404);
  });
});

describe("POST manual retry", () => {
  it("clears the failed marker first and carries priorAttempts into evaluateItem", async () => {
    clearFailedEvaluationMock.mockResolvedValue({ cleared: true, priorAttempts: 2 });
    getItemRevealMock.mockResolvedValue({ ...REVEAL_BASE, eval_status: "pending" });
    const r = await POST(post({ question_id: "q2" }));
    expect(r.status).toBe(200);
    expect(clearFailedEvaluationMock).toHaveBeenCalledWith("at1", "q2");
    expect(evaluateItemMock).toHaveBeenCalledWith("at1", "q2", { priorAttempts: 2 });
  });

  it("malformed body → 400", async () => {
    const r = await POST(post({}));
    expect(r.status).toBe(400);
    expect(evaluateItemMock).not.toHaveBeenCalled();
  });
});
