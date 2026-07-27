import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// /api/admin/quiz/evaluate (dossier force re-eval) route tests: requireAdmin
// first line, section scope enforced via the student's section (NULL section =
// shared, like the dossier route), and the forceReevaluate flow. Cache-row
// deletion + item clearing are covered at the lib level (attempt.test.ts,
// forceReevaluate suite).

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const canActMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  canActOnSection: (scope: string, id: string) => canActMock(scope, id),
}));

const getAccountMock = vi.fn();
vi.mock("@/lib/core/accounts", () => ({
  getAccountForAdmin: (id: string) => getAccountMock(id),
}));

const forceReevaluateMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  forceReevaluate: (...a: unknown[]) => forceReevaluateMock(...a),
}));

import { POST } from "./route";

function post(body: unknown) {
  return new NextRequest("http://localhost/api/admin/quiz/evaluate", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

const STUDENT = {
  id: "st1",
  handle: "S-ADA234",
  section_id: "mon_wed",
  created_on: null,
  first_login_on: null,
  instructor_note: null,
  is_preview: false,
};

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  canActMock.mockReset().mockResolvedValue(true);
  getAccountMock.mockReset().mockResolvedValue(STUDENT);
  forceReevaluateMock.mockReset().mockResolvedValue({
    ok: true,
    eval_status: "done",
    feedback_markdown: "fresh feedback",
  });
});

describe("POST /api/admin/quiz/evaluate", () => {
  it("requireAdmin is the FIRST line: 401 → nothing loaded or re-evaluated", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const r = await POST(post({ account_id: "st1", question_id: "q2" }));
    expect(r.status).toBe(401);
    expect(getAccountMock).not.toHaveBeenCalled();
    expect(forceReevaluateMock).not.toHaveBeenCalled();
  });

  it("out-of-scope section → 403, forceReevaluate never called", async () => {
    requireAdminMock.mockReturnValue({ scope: "ya" });
    canActMock.mockResolvedValue(false);
    const r = await POST(post({ account_id: "st1", question_id: "q2" }));
    expect(r.status).toBe(403);
    expect(canActMock).toHaveBeenCalledWith("ya", "mon_wed");
    expect(forceReevaluateMock).not.toHaveBeenCalled();
  });

  it("a sectionless student is shared: scope check skipped, re-eval runs", async () => {
    getAccountMock.mockResolvedValue({ ...STUDENT, section_id: null });
    const r = await POST(post({ account_id: "st1", question_id: "q2" }));
    expect(r.status).toBe(200);
    expect(canActMock).not.toHaveBeenCalled();
    expect(forceReevaluateMock).toHaveBeenCalledWith("st1", "q2");
  });

  it("happy path: returns the fresh eval state + feedback (no failure internals)", async () => {
    const r = await POST(post({ account_id: "st1", question_id: "q2" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      ok: true,
      eval_status: "done",
      feedback_markdown: "fresh feedback",
    });
    expect(forceReevaluateMock).toHaveBeenCalledWith("st1", "q2");
  });

  it("a re-run that fails again reports eval_status failed with a null body", async () => {
    forceReevaluateMock.mockResolvedValue({ ok: true, eval_status: "failed", feedback_markdown: null });
    const r = await POST(post({ account_id: "st1", question_id: "q2" }));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toEqual({ ok: true, eval_status: "failed", feedback_markdown: null });
    expect(JSON.stringify(body)).not.toContain("attempts");
  });

  it("malformed body → 400 (scope never consulted)", async () => {
    for (const body of [{}, { account_id: "st1" }, { question_id: "q2" }, { account_id: 1, question_id: 2 }]) {
      const r = await POST(post(body));
      expect(r.status).toBe(400);
    }
    expect(canActMock).not.toHaveBeenCalled();
    expect(forceReevaluateMock).not.toHaveBeenCalled();
  });

  it("unknown student / unknown item → 404; uncommitted or MCQ item → 400", async () => {
    getAccountMock.mockResolvedValue(null);
    expect((await POST(post({ account_id: "ghost", question_id: "q2" }))).status).toBe(404);

    getAccountMock.mockResolvedValue(STUDENT);
    forceReevaluateMock.mockResolvedValue({ ok: false, error: "not_found" });
    expect((await POST(post({ account_id: "st1", question_id: "ghost" }))).status).toBe(404);

    forceReevaluateMock.mockResolvedValue({ ok: false, error: "not_evaluable" });
    const r = await POST(post({ account_id: "st1", question_id: "q1" }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "not_evaluable" });
  });
});
