import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// POST /api/quiz/response route tests (parts model): requireStudent first, the
// route-level ~100KB total body cap, partial-map shape validation, and the
// saveDraft error mapping (unknown part / kind rejections → 400, locked → 403).

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const loadQuizContextMock = vi.fn();
const saveDraftMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  loadQuizContext: (...a: unknown[]) => loadQuizContextMock(...a),
  saveDraft: (...a: unknown[]) => saveDraftMock(...a),
}));

import { POST } from "./route";

function post(body: unknown) {
  return new NextRequest("http://localhost/api/quiz/response", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  requireStudentMock.mockReset().mockResolvedValue({ student_id: "st1" });
  loadQuizContextMock.mockReset().mockResolvedValue({ attempt: { id: "at1" } });
  saveDraftMock.mockReset().mockResolvedValue({ ok: true });
});

describe("POST /api/quiz/response", () => {
  it("401s before anything else when signed out", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const r = await POST(post({ question_id: "q1", answers: {} }));
    expect(r.status).toBe(401);
    expect(loadQuizContextMock).not.toHaveBeenCalled();
    expect(saveDraftMock).not.toHaveBeenCalled();
  });

  it("rejects an oversize body (~100KB cap) with 400 BEFORE any DB read", async () => {
    const huge = { question_id: "q1", answers: { c: "x".repeat(150_000) } };
    const r = await POST(post(huge));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "oversize" });
    expect(loadQuizContextMock).not.toHaveBeenCalled();
    expect(saveDraftMock).not.toHaveBeenCalled();
  });

  it("rejects wrong-shape bodies: missing id, non-object/array answers, bad JSON", async () => {
    for (const body of [
      {},
      { answers: {} },
      { question_id: "q1" },
      { question_id: "q1", answers: null },
      { question_id: "q1", answers: [1, 2] },
      { question_id: "q1", answers: "not a map" },
      "{not json",
    ]) {
      const r = await POST(post(body));
      expect(r.status).toBe(400);
    }
    expect(saveDraftMock).not.toHaveBeenCalled();
  });

  it("passes the partial map through to saveDraft", async () => {
    const r = await POST(post({ question_id: "q1", answers: { a: "o1", b: null } }));
    expect(r.status).toBe(200);
    expect(saveDraftMock).toHaveBeenCalledWith({ id: "at1" }, "q1", {
      answers: { a: "o1", b: null },
    });
  });

  it("maps saveDraft rejections: bad_part/kind errors → 400, locked → 403, not_found → 404", async () => {
    for (const [error, status] of [
      ["bad_part", 400],
      ["bad_option", 400],
      ["unknown_blank", 400],
      ["oversize", 400],
      ["bad_shape", 400],
      ["locked", 403],
      ["not_found", 404],
    ] as const) {
      saveDraftMock.mockResolvedValue({ ok: false, error });
      const r = await POST(post({ question_id: "q1", answers: { a: "x" } }));
      expect(r.status).toBe(status);
      expect(await r.json()).toEqual({ error });
    }
  });

  it("409 no_active_quiz when the section has no quiz", async () => {
    loadQuizContextMock.mockResolvedValue(null);
    const r = await POST(post({ question_id: "q1", answers: {} }));
    expect(r.status).toBe(409);
  });
});
