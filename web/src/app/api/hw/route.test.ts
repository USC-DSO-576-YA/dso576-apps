import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// GET /api/hw route tests: requireStudent is the first line (401), the
// homework payload passes through, and the live-class banner flag — ROUTE
// composition of lib/class's getLiveSession — is a bare { open: boolean }
// carrying NOTHING about the question (strip discipline: a student's /hw
// payload must never leak title/prompt/fields/correct_choice).

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const getHomeworkMock = vi.fn();
vi.mock("@/lib/hw/homework", () => ({
  getHomeworkForStudent: (...a: unknown[]) => getHomeworkMock(...a),
}));

const getLiveSessionMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  getLiveSession: (...a: unknown[]) => getLiveSessionMock(...a),
}));

import { GET } from "./route";

const IDENTITY = {
  access_code_id: "ac1",
  student_id: "stu1",
  name: "Ada",
  email: "ada@usc.edu",
  section_id: "ya_a",
};

const HW = {
  section_id: "ya_a",
  quiz_number: 3,
  repo_prefix: "dso576",
  repo_name: "dso576-week3-ada",
  repo_url: null,
  template_repo: null,
  instructions_md: "Do the thing.",
  due_items: ["Practice quiz 3"],
};

// A live session row as lib/class would return it — including the fields the
// banner must NOT forward (correct_choice is the canary).
const LIVE_SESSION = {
  id: "s1",
  question_title: "Secret in-class question",
  question_prompt: "Which is O(n)?",
  fields: [
    {
      id: "pick",
      type: "mcq",
      label: "Pick",
      choices: [{ id: "a", text: "A" }],
      correct_choice: "a",
    },
  ],
  section_id: "ya_a",
  closes_at: new Date(Date.now() + 60_000).toISOString(),
  closed_at: null,
};

beforeEach(() => {
  requireStudentMock.mockReset().mockResolvedValue(IDENTITY);
  getHomeworkMock.mockReset().mockResolvedValue(HW);
  getLiveSessionMock.mockReset().mockResolvedValue(null);
});

function get() {
  return new NextRequest("http://localhost/api/hw");
}

describe("GET /api/hw", () => {
  it("signed out → 401, no lib calls", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const r = await GET(get());
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "unauthorized" });
    expect(getHomeworkMock).not.toHaveBeenCalled();
    expect(getLiveSessionMock).not.toHaveBeenCalled();
  });

  it("no live question → hw + live_class.open false", async () => {
    const r = await GET(get());
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.ok).toBe(true);
    expect(body.hw).toMatchObject({ quiz_number: 3, repo_name: "dso576-week3-ada" });
    expect(body.live_class).toEqual({ open: false });
    expect(getLiveSessionMock).toHaveBeenCalledWith(expect.any(Number), "ya_a");
  });

  it("live question open in the student's section → live_class.open true", async () => {
    getLiveSessionMock.mockResolvedValue(LIVE_SESSION);
    const r = await GET(get());
    const body = await r.json();
    expect(body.live_class).toEqual({ open: true });
  });

  it("no section on the identity → open false, lib/class never queried", async () => {
    requireStudentMock.mockResolvedValue({ ...IDENTITY, section_id: null });
    const r = await GET(get());
    const body = await r.json();
    expect(body.live_class).toEqual({ open: false });
    expect(getLiveSessionMock).not.toHaveBeenCalled();
  });

  it("STRIP: the banner carries NOTHING about the question — exact shape, no leak", async () => {
    getLiveSessionMock.mockResolvedValue(LIVE_SESSION);
    const r = await GET(get());
    const body = await r.json();
    // live_class is EXACTLY { open: true } — any extra key is a leak.
    expect(body.live_class).toEqual({ open: true });
    expect(Object.keys(body.live_class)).toEqual(["open"]);
    // And nothing question-shaped rides anywhere in the payload.
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("correct_choice");
    expect(raw).not.toContain("Secret in-class question");
    expect(raw).not.toContain("Which is O(n)?");
    expect(raw).not.toContain("closes_at");
    expect(raw).not.toContain("session_id");
  });
});
