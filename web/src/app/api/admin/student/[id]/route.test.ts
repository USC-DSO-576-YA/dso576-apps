import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Dossier route tests (plan §4/§6). This route is THE cross-area composition
// point (lib/me + lib/quiz + lib/class + core/github meet here so the feature
// areas never import each other — see lib/layers.test.ts). Covers: requireAdmin
// first, 404 for unknown students, the section scope check (ps/ya only their
// sections; NULL section = shared, visible to all), the composed payload, and
// the rubric leak guard (assertNoNeverClient runs REAL — a rubric anywhere in
// the payload turns into a 500 instead of leaking).

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const canActMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  canActOnSection: (scope: string, id: string) => canActMock(scope, id),
}));

const getStudentMock = vi.fn();
const listReposMock = vi.fn();
vi.mock("@/lib/core/github", () => ({
  getProvisionableStudent: (id: string) => getStudentMock(id),
  listReposForStudent: (id: string) => listReposMock(id),
}));

const getProfileMock = vi.fn();
const listCheckinsMock = vi.fn();
vi.mock("@/lib/me/profile", () => ({
  getProfile: (id: string) => getProfileMock(id),
  listCheckins: (...a: unknown[]) => listCheckinsMock(...a),
}));

const listPastAttemptsMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  listPastAttempts: (id: string) => listPastAttemptsMock(id),
}));

const listStudentHistoryMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  listStudentHistory: (...a: unknown[]) => listStudentHistoryMock(...a),
}));

// Roster-tab participation reads (mock the DB halves; inClassRate runs REAL).
const loadClassPartMock = vi.fn();
vi.mock("@/lib/class/participation", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/class/participation")>();
  return { ...mod, loadClassParticipation: (ids: string[]) => loadClassPartMock(ids) };
});

const committedMock = vi.fn();
const moduleBySectionMock = vi.fn();
vi.mock("@/lib/quiz/participation", () => ({
  committedByStudentModule: (ids: string[]) => committedMock(ids),
  currentModuleBySection: () => moduleBySectionMock(),
}));

// NOTE: @/lib/quiz/strip is NOT mocked — the real assertNoNeverClient guards
// the payload in these tests too.

import { GET } from "./route";
import { pickLatestAttempt } from "./dossier";
import type { PastAttempt } from "@/lib/quiz/attempt";

const STUDENT = {
  id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  github_username: "jt",
};

function attempt(
  quizNumber: number,
  lastCommittedAt: string | null,
  poolCommitted = 5,
  items: unknown[] = []
): PastAttempt {
  return {
    attempt_id: `att-${quizNumber}`,
    module: {
      slug: `quiz-${quizNumber}`,
      label: `Quiz ${quizNumber}`,
      description: null,
      quiz_number: quizNumber,
      required_count: 10,
    },
    homework_committed: Math.min(poolCommitted, 10),
    pool_committed: poolCommitted,
    pool_size: 20,
    last_committed_at: lastCommittedAt,
    items,
  } as unknown as PastAttempt;
}

function req(id = "stu-1") {
  return GET(new NextRequest(`http://localhost/api/admin/student/${id}`), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  canActMock.mockReset().mockResolvedValue(true);
  getStudentMock.mockReset().mockResolvedValue(STUDENT);
  listReposMock.mockReset().mockResolvedValue([
    {
      student_id: "stu-1",
      kind: "01-onboarding",
      repo_full_name: "USC-DSO-576-PS/01-onboarding-jtrojan",
      repo_url: "https://github.com/USC-DSO-576-PS/01-onboarding-jtrojan",
      github_username: "jt",
      org: "USC-DSO-576-PS",
      status: "invited",
      error: null,
    },
  ]);
  getProfileMock.mockReset().mockResolvedValue({
    preferred_name: "JT",
    background: "Econ",
    interests: "",
    goals: "",
    anything_else: "",
    updated_at: "2026-07-01T00:00:00Z",
  });
  listCheckinsMock.mockReset().mockResolvedValue([
    { status: "struggling", message: "pandas", created_at: "2026-07-05T00:00:00Z" },
  ]);
  listPastAttemptsMock
    .mockReset()
    .mockResolvedValue([
      attempt(1, "2026-06-01T00:00:00Z", 10),
      attempt(2, "2026-06-20T00:00:00Z", 7, [{ question: { id: "q1" }, answer_text: "hi" }]),
    ]);
  loadClassPartMock.mockReset().mockResolvedValue({
    held_by_section: new Map([["mon_wed", 10]]),
    submitted_by_student: new Map([["stu-1", new Map([["mon_wed", 8]])]]),
  });
  committedMock.mockReset().mockResolvedValue(new Map([["stu-1", new Map([["mod-2", 7]])]]));
  moduleBySectionMock
    .mockReset()
    .mockResolvedValue(
      new Map([["mon_wed", { module_id: "mod-2", quiz_number: 2, required_count: 10 }]])
    );
  listStudentHistoryMock.mockReset().mockResolvedValue([
    {
      session_id: "s1",
      title: "Reflection",
      label: null,
      opened_at: "2026-06-20T00:00:00Z",
      closes_at: "2026-06-20T00:10:00Z",
      closed_at: "2026-06-20T00:10:00Z",
      fields: [],
      responses: { f1: "interesting: joins" },
      submitted_at: "2026-06-20T00:05:00Z",
      updated_at: "2026-06-20T00:05:00Z",
    },
  ]);
});

describe("guards run before any composition", () => {
  it("no admin cookie → 401, nothing read", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const r = await req();
    expect(r.status).toBe(401);
    expect(getStudentMock).not.toHaveBeenCalled();
  });

  it("unknown student → 404 (before the scope check)", async () => {
    getStudentMock.mockResolvedValue(null);
    const r = await req("nope");
    expect(r.status).toBe(404);
    expect(canActMock).not.toHaveBeenCalled();
    expect(getProfileMock).not.toHaveBeenCalled();
  });

  it("out-of-scope section → 403, dossier never assembled", async () => {
    canActMock.mockResolvedValue(false);
    const r = await req();
    expect(r.status).toBe(403);
    expect(canActMock).toHaveBeenCalledWith("ps", "mon_wed");
    expect(getProfileMock).not.toHaveBeenCalled();
    expect(listPastAttemptsMock).not.toHaveBeenCalled();
  });

  it("a NULL-section student is shared — visible without a scope check", async () => {
    getStudentMock.mockResolvedValue({ ...STUDENT, section_id: null, email: null });
    const r = await req();
    expect(r.status).toBe(200);
    expect(canActMock).not.toHaveBeenCalled();
  });
});

describe("the composed dossier", () => {
  it("assembles profile + check-ins + quiz + class history + repos + participation", async () => {
    const r = await req();
    expect(r.status).toBe(200);
    const body = await r.json();

    expect(body.student).toEqual(STUDENT);
    expect(body.profile.preferred_name).toBe("JT");
    expect(body.checkins[0].status).toBe("struggling");

    // Quiz: per-attempt summary + the LATEST attempt in full (items included).
    expect(body.quiz.attempts).toHaveLength(2);
    expect(body.quiz.attempts[0]).toMatchObject({ quiz_number: 1, pool_committed: 10 });
    expect(body.quiz.latest.module.quiz_number).toBe(2); // newest committed work
    expect(body.quiz.latest.items).toHaveLength(1);

    expect(body.class_history).toHaveLength(1);
    expect(body.class_history[0].responses.f1).toBe("interesting: joins");

    expect(body.repos[0].repo_full_name).toBe("USC-DSO-576-PS/01-onboarding-jtrojan");

    expect(body.participation).toMatchObject({
      quiz_attempts: 2,
      quiz_items_committed: 17,
      class_submissions: 1,
      // The Roster-tab whole-term numbers, wired in via the participation libs.
      in_class: { submitted: 8, held: 10, rate: 0.8 },
      current_quiz: { quiz_number: 2, committed: 7, required: 10 },
    });
  });

  it("no section → no in-class rate / current quiz (null, never NaN)", async () => {
    getStudentMock.mockResolvedValue({ ...STUDENT, section_id: null });
    const r = await req();
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.participation.in_class).toEqual({ submitted: 0, held: 0, rate: null });
    expect(body.participation.current_quiz).toBeNull();
  });

  it("the rubric NEVER leaves the server — a leak turns into a 500", async () => {
    listPastAttemptsMock.mockResolvedValue([
      attempt(2, "2026-06-20T00:00:00Z", 7, [
        { question: { id: "q1", rubric: "SECRET GRADING RUBRIC" } },
      ]),
    ]);
    const r = await req();
    expect(r.status).toBe(500);
    const body = await r.json();
    expect(JSON.stringify(body)).not.toContain("SECRET");
  });
});

describe("pickLatestAttempt", () => {
  it("prefers the most recent committed work", () => {
    const a = attempt(1, "2026-06-25T00:00:00Z");
    const b = attempt(5, "2026-06-10T00:00:00Z");
    expect(pickLatestAttempt([b, a])?.module.quiz_number).toBe(1);
  });

  it("committed work beats an untouched attempt; ties fall back to quiz number", () => {
    const untouchedHigh = attempt(9, null);
    const committed = attempt(2, "2026-06-01T00:00:00Z");
    expect(pickLatestAttempt([untouchedHigh, committed])?.module.quiz_number).toBe(2);

    const u1 = attempt(3, null);
    const u2 = attempt(7, null);
    expect(pickLatestAttempt([u1, u2])?.module.quiz_number).toBe(7);
    expect(pickLatestAttempt([])).toBeNull();
  });
});
