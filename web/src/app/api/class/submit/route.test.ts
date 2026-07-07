import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// POST /api/class/submit route tests. requireStudent + the sessions DB layer
// are mocked (their own suites cover them); the REAL validateSubmission runs.
// Focus here: guard order (auth first), the per-STUDENT rate-limit key (a
// classroom shares one NAT'd IP — an IP key would throttle the whole room),
// and the 16KB body cap.

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const getOpenSessionRowMock = vi.fn();
const upsertSubmissionMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  getOpenSessionRow: (sectionId: string) => getOpenSessionRowMock(sectionId),
  upsertSubmission: (input: unknown) => upsertSubmissionMock(input),
}));

import { POST } from "./route";

const IDENTITY = {
  access_code_id: "ac-1",
  student_id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  active_module_id: null,
};

function liveSession() {
  return {
    id: "sess-1",
    closes_at: new Date(Date.now() + 60_000).toISOString(),
    closed_at: null,
    fields: [{ id: "f1", type: "text", label: "Answer" }],
  };
}

function req(body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new NextRequest("http://localhost/api/class/submit", {
    method: "POST",
    body: text,
    headers: { "content-type": "application/json", ...headers },
  });
}

beforeEach(() => {
  requireStudentMock.mockReset();
  requireStudentMock.mockResolvedValue({ ...IDENTITY });
  getOpenSessionRowMock.mockReset();
  getOpenSessionRowMock.mockResolvedValue(liveSession());
  upsertSubmissionMock.mockReset();
  upsertSubmissionMock.mockImplementation(
    async (input: { responses: Record<string, string> }) => ({
      submitted_at: null,
      updated_at: "2026-07-07T00:00:00Z",
      responses: input.responses,
    })
  );
});

describe("auth guard first", () => {
  it("signed out → 401 before any DB or rate-limit work", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const r = await POST(req({ responses: { f1: "hi" } }));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "unauthorized" });
    expect(getOpenSessionRowMock).not.toHaveBeenCalled();
  });
});

describe("happy path", () => {
  it("saves the authed student's responses against the open session", async () => {
    const r = await POST(req({ responses: { f1: "my answer" } }));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({
      ok: true,
      finalized: false,
      responses: { f1: "my answer" },
    });
    expect(upsertSubmissionMock).toHaveBeenCalledWith(
      expect.objectContaining({ session_id: "sess-1", student_id: "stu-1" })
    );
  });
});

describe("rate limit is keyed per student, not per IP", () => {
  // The in-memory limiter allows 20 hits / 10s per key. All requests here come
  // from the SAME fake classroom IP; only the student identity varies.
  const NAT_HEADERS = { "x-forwarded-for": "128.125.0.1" };

  it("21st burst request from one student → 429; a classmate on the same IP still gets through", async () => {
    requireStudentMock.mockResolvedValue({
      ...IDENTITY,
      student_id: "stu-burst",
    });
    let last: Response | null = null;
    for (let i = 0; i < 21; i++) {
      last = await POST(req({ responses: { f1: `v${i}` } }, NAT_HEADERS));
    }
    expect(last!.status).toBe(429);
    expect(await last!.json()).toEqual({ error: "rate_limited" });

    // Same IP, different student → not throttled.
    requireStudentMock.mockResolvedValue({
      ...IDENTITY,
      student_id: "stu-classmate",
    });
    const r = await POST(req({ responses: { f1: "hello" } }, NAT_HEADERS));
    expect(r.status).toBe(200);
  });
});

describe("payload cap and body validation", () => {
  it("rejects a >16KB body with 413", async () => {
    const big = "x".repeat(17 * 1024);
    const r = await POST(req({ responses: { f1: big } }));
    expect(r.status).toBe(413);
    expect(await r.json()).toEqual({ error: "too_large" });
    expect(upsertSubmissionMock).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON with 400", async () => {
    const r = await POST(req("{not json"));
    expect(r.status).toBe(400);
  });

  it("409 when the student has no section", async () => {
    requireStudentMock.mockResolvedValue({
      ...IDENTITY,
      student_id: "stu-nosection",
      section_id: null,
    });
    const r = await POST(req({ responses: { f1: "hi" } }));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "no_section" });
  });

  it("409 closed when there is no open session", async () => {
    requireStudentMock.mockResolvedValue({
      ...IDENTITY,
      student_id: "stu-closed",
    });
    getOpenSessionRowMock.mockResolvedValue(null);
    const r = await POST(req({ responses: { f1: "hi" } }));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "closed" });
  });
});
