import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// GET /api/quiz/attempt: requireStudent first line; success bodies wear the
// standard { ok: true, … } envelope with the attempt-state fields at the top
// level (it was one of the four bare-JSON stragglers). The rubric guard
// (assertNoNeverClient) runs REAL here — a payload smuggling a rubric would
// fail this suite.

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const loadQuizContextMock = vi.fn();
const getAttemptStateMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  loadQuizContext: (...a: unknown[]) => loadQuizContextMock(...a),
  getAttemptState: (...a: unknown[]) => getAttemptStateMock(...a),
}));

import { GET } from "./route";

const IDENTITY = {
  access_code_id: "ac-1",
  student_id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  active_module_id: "mod-3",
};

const STATE = {
  attempt_id: "att-1",
  module: { quiz_number: 3, label: "Quiz 3 — Loops", required_count: 5 },
  items: [],
};

function req() {
  return new NextRequest("http://localhost/api/quiz/attempt");
}

beforeEach(() => {
  requireStudentMock.mockReset().mockResolvedValue(IDENTITY);
  loadQuizContextMock
    .mockReset()
    .mockResolvedValue({ attempt: { id: "att-1" }, module: { id: "mod-3" } });
  getAttemptStateMock.mockReset().mockResolvedValue(STATE);
});

describe("GET /api/quiz/attempt", () => {
  it("401s before any lib call when signed out", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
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
  });
});
