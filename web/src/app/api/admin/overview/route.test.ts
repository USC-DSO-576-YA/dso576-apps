import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Overview route tests (plan §6): requireAdmin FIRST, and every composed read
// — sections, roster counts, sessions, the CHECK-INS FEED — receives the
// caller's scope (ps/ya never see another instructor's students/sessions).

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const scopedSectionsMock = vi.fn();
const scopedSectionIdsMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  scopedSections: (scope: string) => scopedSectionsMock(scope),
  scopedSectionIds: (scope: string) => scopedSectionIdsMock(scope),
}));

const listAccountsMock = vi.fn();
vi.mock("@/lib/core/accounts", () => ({
  listRosterAccounts: (scope: string) => listAccountsMock(scope),
}));

const currentModuleMock = vi.fn();
vi.mock("@/lib/quiz/participation", () => ({
  currentModuleBySection: () => currentModuleMock(),
}));

const getCronHealthMock = vi.fn();
const listQuizChangesMock = vi.fn();
vi.mock("@/lib/quiz/advance", () => ({
  getCronHealth: (name: string) => getCronHealthMock(name),
  listQuizChanges: (ids: string[] | null, limit: number) => listQuizChangesMock(ids, limit),
}));

const loadQuizStatusMock = vi.fn();
vi.mock("@/lib/quiz/adminStatus", () => ({
  loadQuizStatus: (scope: string) => loadQuizStatusMock(scope),
}));

const listSessionsMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  listSessions: (ids: string[] | null) => listSessionsMock(ids),
}));

const latestCheckinsMock = vi.fn();
vi.mock("@/lib/me/checkins", () => ({
  latestCheckins: (scope: string) => latestCheckinsMock(scope),
}));

import { GET } from "./route";

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}

const FEED = [
  {
    account_id: "s1",
    name: "Ada",
    email: "ada@usc.edu",
    section_id: "ya_a",
    status: "struggling",
    message: "lost on joins",
    created_at: new Date().toISOString(),
  },
];

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ya" });
  scopedSectionsMock.mockReset().mockResolvedValue([
    {
      id: "ya_a",
      label: "YA — A",
      instructor_id: "ya",
      instructor_name: "Yeganeh",
      enrollment_open: true,
    },
  ]);
  scopedSectionIdsMock.mockReset().mockResolvedValue(["ya_a"]);
  listAccountsMock
    .mockReset()
    .mockResolvedValue([{ id: "s1", section_id: "ya_a" }, { id: "s2", section_id: "ya_a" }]);
  currentModuleMock
    .mockReset()
    .mockResolvedValue(
      new Map([["ya_a", { module_id: "m2", quiz_number: 2, required_count: 5 }]])
    );
  listSessionsMock.mockReset().mockResolvedValue([
    { id: "sess1", section_id: "ya_a", opened_at: new Date().toISOString(), closed_at: null },
    { id: "sess0", section_id: "ya_a", opened_at: "2026-01-05T20:00:00Z", closed_at: "2026-01-05T20:30:00Z" },
  ]);
  latestCheckinsMock.mockReset().mockResolvedValue(FEED);
  getCronHealthMock.mockReset().mockResolvedValue({
    name: "advance-sections",
    last_success_at: "2026-07-07T14:00:00.000Z",
    last_status: "ok",
    detail: "0 changed",
  });
  listQuizChangesMock.mockReset().mockResolvedValue([
    {
      section_id: "ya_a",
      from_quiz: 1,
      to_quiz: 2,
      trigger: "heal",
      actor: "quiz-load",
      created_at: "2026-07-07T13:00:00.000Z",
    },
  ]);
  loadQuizStatusMock.mockReset().mockResolvedValue({
    rows: [
      { section_id: "ya_a", label: "YA — A", schedule_unresolvable: false },
      { section_id: "ya_b", label: "YA — B", schedule_unresolvable: true },
    ],
    schedule: {},
    now_pacific: "2026-07-07T08:00",
  });
});

describe("GET /api/admin/overview", () => {
  it("401 before any composed read when the admin cookie is missing", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const r = await GET(get("/api/admin/overview"));
    expect(r.status).toBe(401);
    expect(scopedSectionsMock).not.toHaveBeenCalled();
    expect(latestCheckinsMock).not.toHaveBeenCalled();
    expect(listSessionsMock).not.toHaveBeenCalled();
    expect(getCronHealthMock).not.toHaveBeenCalled();
    expect(listQuizChangesMock).not.toHaveBeenCalled();
    expect(loadQuizStatusMock).not.toHaveBeenCalled();
  });

  it("every composed read is SCOPE-filtered (the check-in feed included)", async () => {
    const r = await GET(get("/api/admin/overview"));
    expect(r.status).toBe(200);
    expect(scopedSectionsMock).toHaveBeenCalledWith("ya");
    expect(listAccountsMock).toHaveBeenCalledWith("ya");
    expect(latestCheckinsMock).toHaveBeenCalledWith("ya"); // feed scope
    expect(listSessionsMock).toHaveBeenCalledWith(["ya_a"]); // sessions scope
    expect(listQuizChangesMock).toHaveBeenCalledWith(["ya_a"], 5); // change-log scope
    expect(loadQuizStatusMock).toHaveBeenCalledWith("ya"); // unresolvable scope
  });

  it("returns headline counts + per-section state + the newest-first feed", async () => {
    const r = await GET(get("/api/admin/overview"));
    const body = await r.json();
    expect(body.accounts_total).toBe(2);
    expect(body.sessions_today).toBe(1); // only the session opened today
    expect(body.sections).toEqual([
      {
        id: "ya_a",
        label: "YA — A",
        instructor_name: "Yeganeh",
        enrollment_open: true,
        current_quiz: 2,
        account_count: 2,
      },
    ]);
    expect(body.checkins).toEqual(FEED);
  });

  it("returns the OPS-HEALTH block: heartbeat, labeled change log, unresolvable sections", async () => {
    const r = await GET(get("/api/admin/overview"));
    const body = await r.json();
    expect(getCronHealthMock).toHaveBeenCalledWith("advance-sections");
    expect(body.ops.cron).toEqual({
      name: "advance-sections",
      last_success_at: "2026-07-07T14:00:00.000Z",
      last_status: "ok",
      detail: "0 changed",
    });
    expect(body.ops.changes).toEqual([
      {
        section_id: "ya_a",
        section_label: "YA — A", // resolved from the scoped sections
        from_quiz: 1,
        to_quiz: 2,
        trigger: "heal",
        actor: "quiz-load",
        created_at: "2026-07-07T13:00:00.000Z",
      },
    ]);
    // Only the flagged section's label — the resolvable one stays out.
    expect(body.ops.unresolvable).toEqual(["YA — B"]);
  });

  it("a never-reported cron surfaces as ops.cron = null (not an error)", async () => {
    getCronHealthMock.mockResolvedValue(null);
    const r = await GET(get("/api/admin/overview"));
    expect(r.status).toBe(200);
    expect((await r.json()).ops.cron).toBeNull();
  });
});
