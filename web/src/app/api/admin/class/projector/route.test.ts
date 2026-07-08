import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// GET /api/admin/class/projector route tests: requireAdmin is the FIRST line
// (401 before any lib call), out-of-scope sections 403, the live payload's
// tally is correct (preview submissions excluded from responded + per-choice
// counts), the no-live shape is calm ({ live: null } + sections), the default
// section pick prefers a live section, and — anonymity — no student name or
// response text appears anywhere in the payload.

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const canActMock = vi.fn();
const scopedSectionsMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  canActOnSection: (scope: string, id: string) => canActMock(scope, id),
  scopedSections: (scope: string) => scopedSectionsMock(scope),
}));

const getLiveSessionMock = vi.fn();
const listSubsWithStudentsMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  getLiveSession: (...a: unknown[]) => getLiveSessionMock(...a),
  listSubmissionsWithStudents: (...a: unknown[]) => listSubsWithStudentsMock(...a),
}));

import { GET } from "./route";

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}

const SECTIONS = [
  { id: "ya_a", label: "Section A", instructor_id: "ya", instructor_name: "Yeganeh" },
  { id: "ya_b", label: "Section B", instructor_id: "ya", instructor_name: "Yeganeh" },
];

function liveSession(over: Record<string, unknown> = {}) {
  return {
    id: "s1",
    question_id: "q1",
    question_slug: "vote",
    question_title: "Class vote",
    question_prompt: "Which approach wins?",
    inputs: null,
    fields: [
      {
        id: "pick",
        type: "mcq",
        label: "Pick one",
        required: true,
        choices: [
          { id: "a", text: "Loop" },
          { id: "b", text: "Vectorize" },
        ],
        correct_choice: "b",
      },
      { id: "why", type: "text", label: "Why?", required: false },
    ],
    section_id: "ya_a",
    label: null,
    opened_at: "2026-07-07T17:00:00.000Z",
    closes_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    closed_at: null,
    ...over,
  };
}

function subRow(
  student: string,
  responses: Record<string, string>,
  is_preview = false
) {
  return {
    id: `sub-${student}`,
    session_id: "s1",
    student_id: student,
    student_name: `Name of ${student}`,
    email: `${student}@usc.edu`,
    is_preview,
    responses,
    submitted_at: null,
    updated_at: "2026-07-07T17:01:00.000Z",
  };
}

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ya" });
  canActMock.mockReset().mockResolvedValue(true);
  scopedSectionsMock.mockReset().mockResolvedValue(SECTIONS);
  getLiveSessionMock.mockReset().mockResolvedValue(null);
  listSubsWithStudentsMock.mockReset().mockResolvedValue([]);
});

describe("auth + scope", () => {
  it("no/invalid admin cookie → 401 before any lib call", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const r = await GET(get("/api/admin/class/projector?section=ya_a"));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "unauthorized" });
    expect(scopedSectionsMock).not.toHaveBeenCalled();
    expect(getLiveSessionMock).not.toHaveBeenCalled();
  });

  it("out-of-scope section → 403, session layer untouched", async () => {
    requireAdminMock.mockReturnValue({ scope: "ps" });
    canActMock.mockResolvedValue(false);
    const r = await GET(get("/api/admin/class/projector?section=ya_a"));
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "forbidden" });
    expect(canActMock).toHaveBeenCalledWith("ps", "ya_a");
    expect(getLiveSessionMock).not.toHaveBeenCalled();
    expect(listSubsWithStudentsMock).not.toHaveBeenCalled();
  });
});

describe("no live question", () => {
  it("explicit section, nothing live → { live: null } + the section picker data", async () => {
    const r = await GET(get("/api/admin/class/projector?section=ya_b"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({
      ok: true,
      section_id: "ya_b",
      live: null,
      sections: [
        { id: "ya_a", label: "Section A" },
        { id: "ya_b", label: "Section B" },
      ],
    });
    expect(listSubsWithStudentsMock).not.toHaveBeenCalled();
  });

  it("no ?section and nothing live anywhere → defaults to the first section", async () => {
    const r = await GET(get("/api/admin/class/projector"));
    const body = await r.json();
    expect(body.section_id).toBe("ya_a");
    expect(body.live).toBeNull();
  });
});

describe("default section pick", () => {
  it("no ?section → the first in-scope section WITH a live question wins", async () => {
    getLiveSessionMock.mockImplementation(async (_now: number, sectionId: string) =>
      sectionId === "ya_b" ? liveSession({ section_id: "ya_b" }) : null
    );
    const r = await GET(get("/api/admin/class/projector"));
    const body = await r.json();
    expect(body.section_id).toBe("ya_b");
    expect(body.live).toMatchObject({ session_id: "s1", title: "Class vote" });
  });
});

describe("live tally", () => {
  it("per-choice counts + responded EXCLUDE preview; correct_choice is present (admin payload)", async () => {
    getLiveSessionMock.mockResolvedValue(liveSession());
    listSubsWithStudentsMock.mockResolvedValue([
      subRow("stu1", { pick: "b", why: "faster" }),
      subRow("stu2", { pick: "a" }),
      subRow("stu3", { pick: "b", why: "   " }), // blank text ≠ answered
      subRow("prev", { pick: "b", why: "instructor testing" }, true),
    ]);

    const r = await GET(get("/api/admin/class/projector?section=ya_a"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.live.responded).toBe(3); // preview row not counted

    const mcq = body.live.fields[0];
    expect(mcq.choices).toEqual([
      { id: "a", text: "Loop", count: 1 },
      { id: "b", text: "Vectorize", count: 2 }, // preview pick excluded
    ]);
    expect(mcq.answered).toBe(3);
    expect(mcq.correct_choice).toBe("b"); // reveal toggle needs it (admin-only)

    const text = body.live.fields[1];
    expect(text).toMatchObject({ type: "text", answered: 1, choices: null });
  });

  it("ANONYMOUS: no student names, emails, ids, or response text in the payload", async () => {
    getLiveSessionMock.mockResolvedValue(liveSession());
    listSubsWithStudentsMock.mockResolvedValue([
      subRow("stu1", { pick: "b", why: "my secret reasoning" }),
    ]);
    const r = await GET(get("/api/admin/class/projector?section=ya_a"));
    const raw = JSON.stringify(await r.json());
    expect(raw).not.toContain("Name of stu1");
    expect(raw).not.toContain("stu1@usc.edu");
    expect(raw).not.toContain("stu1");
    expect(raw).not.toContain("my secret reasoning");
  });
});
