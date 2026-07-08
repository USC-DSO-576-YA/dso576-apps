import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Student /api/class/* GET routes: requireStudent first line, and success
// bodies wear the standard { ok: true, … } envelope (both were bare-JSON
// stragglers). The instructor-field guard (assertNoInstructorFields) runs
// REAL — a live payload smuggling correct_choice would fail this suite.

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const getLiveSessionMock = vi.fn();
const toClientLiveMock = vi.fn();
const getSessionMock = vi.fn();
const getSubmissionByStudentMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  getLiveSession: (...a: unknown[]) => getLiveSessionMock(...a),
  toClientLive: (...a: unknown[]) => toClientLiveMock(...a),
  getSession: (...a: unknown[]) => getSessionMock(...a),
  getSubmissionByStudent: (...a: unknown[]) => getSubmissionByStudentMock(...a),
}));

import { GET as LIVE_GET } from "./live/route";
import { GET as MY_SUBMISSION_GET } from "./my-submission/route";

const IDENTITY = {
  access_code_id: "ac-1",
  student_id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  active_module_id: "mod-3",
};

const CLIENT_LIVE = {
  session_id: "sess-1",
  title: "Warm-up",
  prompt: "Think about loops.",
  inputs: null,
  fields: [{ id: "response", type: "text", label: "Your response", required: true, size: null, choices: null }],
  closes_at: "2026-07-07T18:05:00.000Z",
  server_now: "2026-07-07T18:00:00.000Z",
};

function req(url: string) {
  return new NextRequest(`http://localhost${url}`);
}

beforeEach(() => {
  requireStudentMock.mockReset().mockResolvedValue(IDENTITY);
  getLiveSessionMock.mockReset().mockResolvedValue({ id: "sess-1" });
  toClientLiveMock.mockReset().mockReturnValue(CLIENT_LIVE);
  getSessionMock.mockReset().mockResolvedValue({ id: "sess-1" });
  getSubmissionByStudentMock
    .mockReset()
    .mockResolvedValue({ responses: { response: "hi" }, submitted_at: "2026-07-07T18:01:00Z" });
});

describe("GET /api/class/live", () => {
  it("401s when signed out (the client renders the sign-in gate)", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const res = await LIVE_GET(req("/api/class/live"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("no section → { ok, live: false, section_known: false, server_now }", async () => {
    requireStudentMock.mockResolvedValue({ ...IDENTITY, section_id: null });
    const res = await LIVE_GET(req("/api/class/live"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.live).toBe(false);
    expect(body.section_known).toBe(false);
    expect(typeof body.server_now).toBe("string");
  });

  it("no live session → { ok, live: false, section_known: true }", async () => {
    getLiveSessionMock.mockResolvedValue(null);
    const body = await (await LIVE_GET(req("/api/class/live"))).json();
    expect(body).toMatchObject({ ok: true, live: false, section_known: true });
  });

  it("live session → { ok, live: true, …stripped payload }", async () => {
    const body = await (await LIVE_GET(req("/api/class/live"))).json();
    expect(body).toEqual({ ok: true, live: true, section_known: true, ...CLIENT_LIVE });
  });
});

describe("GET /api/class/my-submission", () => {
  it("401s when signed out", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const res = await MY_SUBMISSION_GET(req("/api/class/my-submission?session=sess-1"));
    expect(res.status).toBe(401);
  });

  it("missing session param → { ok, found: false }", async () => {
    const body = await (await MY_SUBMISSION_GET(req("/api/class/my-submission"))).json();
    expect(body).toEqual({ ok: true, found: false });
    expect(getSessionMock).not.toHaveBeenCalled();
  });

  it("unknown session id → 404 invalid_session", async () => {
    getSessionMock.mockResolvedValue(null);
    const res = await MY_SUBMISSION_GET(req("/api/class/my-submission?session=nope"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "invalid_session" });
  });

  it("no submission yet → { ok, found: false }", async () => {
    getSubmissionByStudentMock.mockResolvedValue(null);
    const body = await (
      await MY_SUBMISSION_GET(req("/api/class/my-submission?session=sess-1"))
    ).json();
    expect(body).toEqual({ ok: true, found: false });
  });

  it("saved submission → { ok, found: true, responses, submitted }", async () => {
    const body = await (
      await MY_SUBMISSION_GET(req("/api/class/my-submission?session=sess-1"))
    ).json();
    expect(body).toEqual({
      ok: true,
      found: true,
      responses: { response: "hi" },
      submitted: true,
    });
  });
});
