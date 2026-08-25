import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// GET /api/hw route tests: requireAccount is the first line (401), the
// homework payload passes through, and the live-class banner flag — ROUTE
// composition of lib/class's getLiveSession — is a bare { open: boolean }
// carrying NOTHING about the question (strip discipline: a student's /hw
// payload must never leak title/prompt/fields/correct_choice).

const requireAccountMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAccount: (req: unknown) => requireAccountMock(req),
}));

const getHomeworkMock = vi.fn();
vi.mock("@/lib/hw/homework", () => ({
  getHomeworkForAccount: (...a: unknown[]) => getHomeworkMock(...a),
}));

const getLiveSessionMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  getLiveSession: (...a: unknown[]) => getLiveSessionMock(...a),
}));

const getScheduleRowsMock = vi.fn();
vi.mock("@/lib/quiz/schedule-db", () => ({
  getScheduleRows: (...a: unknown[]) => getScheduleRowsMock(...a),
}));

const loadRealSectionsMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  loadRealSections: (...a: unknown[]) => loadRealSectionsMock(...a),
}));

const healMock = vi.fn();
vi.mock("@/lib/quiz/advance", () => ({
  healSectionQuiz: (...a: unknown[]) => healMock(...a),
}));

import { GET } from "./route";

const IDENTITY = {
  access_code_id: "ac1",
  account_id: "stu1",
  name: "Ada",
  email: "ada@usc.edu",
  section_id: "ya_a",
  active_module_id: "mod-3",
  is_preview: false,
};

const HW = {
  section_id: "ya_a",
  quiz_number: 3,
  clone_repo: "USC-DSO-576-YA/03-frame",
  links: {
    github_url: "https://github.com/USC-DSO-576-YA/03-frame",
    clone_url: "https://github.com/USC-DSO-576-YA/03-frame.git",
    zip_url: "https://github.com/USC-DSO-576-YA/03-frame/archive/refs/heads/main.zip",
  },
  gradescope_url: "https://www.gradescope.com/courses/1364142/assignments/8455924",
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
  requireAccountMock.mockReset().mockResolvedValue(IDENTITY);
  getHomeworkMock.mockReset().mockResolvedValue(HW);
  getLiveSessionMock.mockReset().mockResolvedValue(null);
  getScheduleRowsMock.mockReset().mockResolvedValue({});
  loadRealSectionsMock.mockReset().mockResolvedValue([
    {
      id: "ya_a",
      instructor_id: "ya",
      meeting_days: "mon_wed",
      meeting_time: "11:00",
    },
  ]);
  healMock.mockReset().mockResolvedValue(null); // in sync by default
});

function get() {
  return new NextRequest("http://localhost/api/hw");
}

describe("GET /api/hw", () => {
  it("signed out → 401, no lib calls", async () => {
    requireAccountMock.mockRejectedValue(new HttpError(401, "unauthorized"));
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
    expect(body.hw).toMatchObject({
      quiz_number: 3,
      clone_repo: "USC-DSO-576-YA/03-frame",
      gradescope_url: "https://www.gradescope.com/courses/1364142/assignments/8455924",
    });
    expect(body.live_class).toEqual({ open: false });
    expect(getLiveSessionMock).toHaveBeenCalledWith(expect.any(Number), "ya_a");
  });

  it("live question open in the student's section → live_class.open true", async () => {
    getLiveSessionMock.mockResolvedValue(LIVE_SESSION);
    const r = await GET(get());
    const body = await r.json();
    expect(body.live_class).toEqual({ open: true });
  });

  it("hw_due_before uses THIS week's quiz date and YA's 11:00 am policy", async () => {
    requireAccountMock.mockResolvedValue({ ...IDENTITY, section_id: "ya_c" });
    getHomeworkMock.mockResolvedValue({ ...HW, section_id: "ya_c" });
    loadRealSectionsMock.mockResolvedValue([
      {
        id: "ya_c",
        instructor_id: "ya",
        meeting_days: "mon_wed",
        meeting_time: "14:00",
      },
    ]);
    getScheduleRowsMock.mockResolvedValue({
      ya_c: [
        { quiz_number: 3, advance_at: "2026-09-14T14:00" },
        { quiz_number: 4, advance_at: "2026-09-21T14:00" },
      ],
    });
    const r = await GET(get());
    const body = await r.json();
    // HW is week 3 → the deadline uses Quiz 3's date, not Quiz 4's, but YA's
    // common 11:00 deadline, not this section's 2:00 pm meeting time.
    // (Regression 2026-08-17: this returned quiz 4's date, so /hw told students
    // Practice Quiz N was due a week after the quiz it prepares them for.)
    expect(body.hw_due_before).toBe("2026-09-14T11:00");
    expect(getScheduleRowsMock).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: "ya_c" })])
    );
  });

  it("keeps quiz-start homework deadlines for other instructors", async () => {
    requireAccountMock.mockResolvedValue({ ...IDENTITY, section_id: "tue_thu" });
    getHomeworkMock.mockResolvedValue({ ...HW, section_id: "tue_thu" });
    loadRealSectionsMock.mockResolvedValue([
      {
        id: "tue_thu",
        instructor_id: "ps",
        meeting_days: "tue_thu",
        meeting_time: "09:30",
      },
    ]);
    getScheduleRowsMock.mockResolvedValue({
      tue_thu: [{ quiz_number: 3, advance_at: "2026-09-15T09:30" }],
    });
    const body = await (await GET(get())).json();
    expect(body.hw_due_before).toBe("2026-09-15T09:30");
  });

  it("hw_due_before is null when this week's quiz has no schedule row (no rows / read failure)", async () => {
    // No entry for quiz 3 → null.
    getScheduleRowsMock.mockResolvedValue({
      ya_a: [{ quiz_number: 4, advance_at: "2026-09-22T09:30" }],
    });
    let body = await (await GET(get())).json();
    expect(body.hw_due_before).toBeNull();
    // A schedule read failure degrades to null, never a 500 (best-effort).
    getScheduleRowsMock.mockRejectedValue(new Error("db down"));
    const r = await GET(get());
    expect(r.status).toBe(200);
    body = await r.json();
    expect(body.hw_due_before).toBeNull();
    expect(body.hw).toMatchObject({ quiz_number: 3 });
  });

  it("no section on the identity → open false, lib/class never queried", async () => {
    requireAccountMock.mockResolvedValue({ ...IDENTITY, section_id: null });
    const r = await GET(get());
    const body = await r.json();
    expect(body.live_class).toEqual({ open: false });
    expect(getLiveSessionMock).not.toHaveBeenCalled();
  });

  it("self-heal: a behind-schedule section refreshes the module used for the hw load", async () => {
    healMock.mockResolvedValue({ from_module_id: "mod-3", to_module_id: "mod-4" });
    const r = await GET(get());
    expect(r.status).toBe(200);
    expect(healMock).toHaveBeenCalledWith("ya_a");
    // getHomeworkForAccount received the REFRESHED identity, not the stale one.
    expect(getHomeworkMock).toHaveBeenCalledWith(
      expect.objectContaining({ active_module_id: "mod-4" })
    );
  });

  it("self-heal: a PINNED module (identity not following the section) is left alone", async () => {
    requireAccountMock.mockResolvedValue({ ...IDENTITY, active_module_id: "mod-pinned" });
    healMock.mockResolvedValue({ from_module_id: "mod-3", to_module_id: "mod-4" });
    await GET(get());
    expect(getHomeworkMock).toHaveBeenCalledWith(
      expect.objectContaining({ active_module_id: "mod-pinned" })
    );
  });

  it("self-heal: preview identities never heal; heal failures never break /hw", async () => {
    requireAccountMock.mockResolvedValue({ ...IDENTITY, is_preview: true });
    await GET(get());
    expect(healMock).not.toHaveBeenCalled();

    requireAccountMock.mockResolvedValue(IDENTITY);
    healMock.mockRejectedValue(new Error("db down"));
    const r = await GET(get());
    expect(r.status).toBe(200);
    expect((await r.json()).hw).toBeTruthy();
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
