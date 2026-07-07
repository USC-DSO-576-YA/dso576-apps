import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Admin /api/admin/quiz/* (Quizzes tab) route tests: requireAdmin first line,
// status is scope-loaded, and quiz overrides enforce section scope (ps cannot
// set ya's sections and vice versa; 'all' can) before flowing through
// setSectionQuiz — THE choke point that writes quiz_change_log — with
// trigger "manual" and the caller's scope as the actor.

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const canActMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  canActOnSection: (scope: string, id: string) => canActMock(scope, id),
}));

const loadQuizStatusMock = vi.fn();
vi.mock("@/lib/quiz/adminStatus", () => ({
  loadQuizStatus: (scope: string) => loadQuizStatusMock(scope),
}));

const setSectionQuizMock = vi.fn();
vi.mock("@/lib/quiz/advance", () => ({
  setSectionQuiz: (...a: unknown[]) => setSectionQuizMock(...a),
}));

import { GET as STATUS } from "./status/route";
import { POST as SET } from "./set/route";

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}
function post(url: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  canActMock.mockReset().mockResolvedValue(true);
  loadQuizStatusMock.mockReset().mockResolvedValue({
    rows: [
      {
        section_id: "mon_wed",
        label: "Mon/Wed",
        instructor_name: "Peng Shi",
        meeting_days: "mon_wed",
        meeting_time: "12:30",
        current: 2,
        scheduled: 3,
        diverges: true,
      },
    ],
    schedule: { mon_wed: [{ quiz_number: 3, advance_at: "2026-09-09T12:30" }] },
    now_pacific: "2026-09-10T09:00",
  });
  setSectionQuizMock.mockReset().mockResolvedValue({ ok: true, from: 2, to: 3 });
});

describe("requireAdmin is the FIRST line of /api/admin/quiz/*", () => {
  it("no admin cookie → 401, nothing loaded or written", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const responses = await Promise.all([
      STATUS(get("/api/admin/quiz/status")),
      SET(post("/api/admin/quiz/set", { section_id: "mon_wed", quiz_number: 3 })),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "unauthorized" });
    }
    expect(loadQuizStatusMock).not.toHaveBeenCalled();
    expect(setSectionQuizMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/quiz/status", () => {
  it("loads the caller's scope and returns rows + schedule + divergence flags", async () => {
    const r = await STATUS(get("/api/admin/quiz/status"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(loadQuizStatusMock).toHaveBeenCalledWith("ps");
    expect(body.rows[0]).toMatchObject({ section_id: "mon_wed", current: 2, scheduled: 3, diverges: true });
    expect(body.schedule.mon_wed).toHaveLength(1);
  });
});

describe("POST /api/admin/quiz/set", () => {
  it("ya cannot set ps's section → 403, setSectionQuiz never called", async () => {
    requireAdminMock.mockReturnValue({ scope: "ya" });
    canActMock.mockResolvedValue(false);
    const r = await SET(post("/api/admin/quiz/set", { section_id: "mon_wed", quiz_number: 3 }));
    expect(r.status).toBe(403);
    expect(canActMock).toHaveBeenCalledWith("ya", "mon_wed");
    expect(setSectionQuizMock).not.toHaveBeenCalled();
  });

  it("ps sets an owned section: flows through setSectionQuiz (trigger manual, actor = scope)", async () => {
    const r = await SET(post("/api/admin/quiz/set", { section_id: "mon_wed", quiz_number: 3 }));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(setSectionQuizMock).toHaveBeenCalledWith("mon_wed", 3, {
      trigger: "manual",
      actor: "ps",
    });
    expect(body).toMatchObject({ ok: true, section_id: "mon_wed", from: 2, to: 3 });
  });

  it("the super-admin ('all') can set any section", async () => {
    requireAdminMock.mockReturnValue({ scope: "all" });
    const r = await SET(post("/api/admin/quiz/set", { section_id: "ya_b", quiz_number: 5 }));
    expect(r.status).toBe(200);
    expect(canActMock).toHaveBeenCalledWith("all", "ya_b");
    expect(setSectionQuizMock).toHaveBeenCalledWith("ya_b", 5, { trigger: "manual", actor: "all" });
  });

  it("malformed body / out-of-range quiz → 400 (scope never consulted)", async () => {
    for (const body of [
      {},
      { section_id: "mon_wed" },
      { section_id: "mon_wed", quiz_number: 0 },
      { section_id: "mon_wed", quiz_number: 14 },
      { section_id: "mon_wed", quiz_number: 2.5 },
    ]) {
      const r = await SET(post("/api/admin/quiz/set", body));
      expect(r.status).toBe(400);
    }
    expect(canActMock).not.toHaveBeenCalled();
    expect(setSectionQuizMock).not.toHaveBeenCalled();
  });

  it("a lib rejection (unknown quiz/section) surfaces as 400 with the code", async () => {
    setSectionQuizMock.mockResolvedValue({ ok: false, error: "unknown_section" });
    const r = await SET(post("/api/admin/quiz/set", { section_id: "ghost", quiz_number: 3 }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "unknown_section" });
  });
});
