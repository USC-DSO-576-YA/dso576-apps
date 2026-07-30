import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Dossier route tests (plan §4.5). This route is THE cross-area composition
// point (lib/me + lib/quiz + lib/class meet here so the feature areas never
// import each other). Covers: requireAdmin first, 404 for unknown accounts, the
// section scope check (NULL section = shared), the composed HANDLE-keyed
// payload, the rubric leak guard, and the POST scrub actions (note + redactions
// + clear-answer) which are content-clears that keep participation credit.

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const canActMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  canActOnSection: (scope: string, id: string) => canActMock(scope, id),
}));

const getAccountMock = vi.fn();
const setNoteMock = vi.fn();
vi.mock("@/lib/core/accounts", () => ({
  getAccountForAdmin: (id: string) => getAccountMock(id),
  setInstructorNote: (...a: unknown[]) => setNoteMock(...a),
}));

const listCheckinsMock = vi.fn();
const accountForCheckinMock = vi.fn();
const redactCheckinMock = vi.fn();
vi.mock("@/lib/me/checkins", () => ({
  listCheckins: (...a: unknown[]) => listCheckinsMock(...a),
  accountForCheckin: (...a: unknown[]) => accountForCheckinMock(...a),
  redactCheckin: (...a: unknown[]) => redactCheckinMock(...a),
}));

const listPastAttemptsMock = vi.fn();
const clearOpenAnswersMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  listPastAttempts: (id: string) => listPastAttemptsMock(id),
  clearOpenAnswers: (...a: unknown[]) => clearOpenAnswersMock(...a),
}));

const listAccountHistoryMock = vi.fn();
const accountForSubmissionMock = vi.fn();
const redactSubmissionMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  listAccountHistory: (...a: unknown[]) => listAccountHistoryMock(...a),
  accountForSubmission: (...a: unknown[]) => accountForSubmissionMock(...a),
  redactSubmission: (...a: unknown[]) => redactSubmissionMock(...a),
}));

// Participation reads (mock the DB halves; countHeldForAccount + inClassRate run REAL).
const loadClassPartMock = vi.fn();
vi.mock("@/lib/class/participation", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/class/participation")>();
  return { ...mod, loadClassParticipation: (ids: string[]) => loadClassPartMock(ids) };
});

const committedMock = vi.fn();
const moduleBySectionMock = vi.fn();
vi.mock("@/lib/quiz/participation", () => ({
  committedByAccountModule: (ids: string[]) => committedMock(ids),
  currentModuleBySection: () => moduleBySectionMock(),
}));

// @/lib/quiz/strip is NOT mocked — the real assertNoNeverClient guards here too.

import { GET, POST } from "./route";
import { pickLatestAttempt } from "./dossier";
import type { PastAttempt } from "@/lib/quiz/attempt";

const ACCOUNT = {
  id: "acc-1",
  handle: "S-JT1234",
  section_id: "mon_wed",
  created_on: null,
  first_login_on: "2026-06-02",
  instructor_note: null,
  is_preview: false,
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
      sample_size: 10,
      expected_samples: 1,
      required_total: 10,
    },
    homework_committed: Math.min(poolCommitted, 10),
    pool_committed: poolCommitted,
    pool_size: 20,
    last_committed_on: lastCommittedAt,
    items,
  } as unknown as PastAttempt;
}

function getReq(id = "acc-1") {
  return GET(new NextRequest(`http://localhost/api/admin/account/${id}`), {
    params: Promise.resolve({ id }),
  });
}
function postReq(body: unknown, id = "acc-1") {
  return POST(
    new NextRequest(`http://localhost/api/admin/account/${id}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
    { params: Promise.resolve({ id }) }
  );
}

// 10 non-warmup mon_wed sessions → held 10 for a null-created_on account.
const SESSIONS = Array.from({ length: 10 }, () => ({
  section_id: "mon_wed",
  opened_on: "2026-06-01",
  is_warmup: false,
}));

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  canActMock.mockReset().mockResolvedValue(true);
  getAccountMock.mockReset().mockResolvedValue(ACCOUNT);
  setNoteMock.mockReset().mockResolvedValue("saved note");
  accountForCheckinMock.mockReset().mockResolvedValue("acc-1");
  redactCheckinMock.mockReset().mockResolvedValue(undefined);
  accountForSubmissionMock.mockReset().mockResolvedValue("acc-1");
  redactSubmissionMock.mockReset().mockResolvedValue(undefined);
  clearOpenAnswersMock.mockReset().mockResolvedValue({ ok: true });
  listCheckinsMock.mockReset().mockResolvedValue([
    { id: 1, status: "struggling", message: "pandas", created_on: "2026-07-05" },
  ]);
  listPastAttemptsMock
    .mockReset()
    .mockResolvedValue([
      attempt(1, "2026-06-01T00:00:00Z", 10),
      attempt(2, "2026-06-20T00:00:00Z", 7, [{ question: { id: "q1" }, answers: { w: "hi" } }]),
    ]);
  loadClassPartMock.mockReset().mockResolvedValue({
    sessions: SESSIONS,
    submitted_by_account: new Map([["acc-1", new Map([["mon_wed", 8]])]]),
  });
  committedMock.mockReset().mockResolvedValue(new Map([["acc-1", new Map([["mod-2", 7]])]]));
  moduleBySectionMock
    .mockReset()
    .mockResolvedValue(
      new Map([["mon_wed", { module_id: "mod-2", quiz_number: 2, required_total: 10 }]])
    );
  listAccountHistoryMock.mockReset().mockResolvedValue([
    {
      submission_id: "sub-1",
      session_id: "s1",
      title: "Reflection",
      label: null,
      is_warmup: false,
      opened_at: "2026-06-20T00:00:00Z",
      closes_at: "2026-06-20T00:10:00Z",
      closed_at: "2026-06-20T00:10:00Z",
      fields: [],
      responses: { f1: "interesting: joins" },
      submitted: true,
    },
  ]);
});

describe("GET guards run before any composition", () => {
  it("no admin cookie → 401, nothing read", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const r = await getReq();
    expect(r.status).toBe(401);
    expect(getAccountMock).not.toHaveBeenCalled();
  });

  it("unknown account → 404 (before the scope check)", async () => {
    getAccountMock.mockResolvedValue(null);
    const r = await getReq("nope");
    expect(r.status).toBe(404);
    expect(canActMock).not.toHaveBeenCalled();
    expect(listCheckinsMock).not.toHaveBeenCalled();
  });

  it("out-of-scope account → SAME 404 as nonexistent (no enumeration oracle)", async () => {
    // The body for a nonexistent id.
    getAccountMock.mockResolvedValueOnce(null);
    const notFound = await getReq("nope");
    const notFoundBody = await notFound.json();
    expect(notFound.status).toBe(404);

    // An out-of-scope (exists, wrong section) id must be indistinguishable.
    canActMock.mockResolvedValue(false);
    const r = await getReq();
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual(notFoundBody);
    expect(canActMock).toHaveBeenCalledWith("ps", "mon_wed");
    expect(listCheckinsMock).not.toHaveBeenCalled();
  });

  it("a NULL-section account is shared — visible without a scope check", async () => {
    getAccountMock.mockResolvedValue({ ...ACCOUNT, section_id: null });
    const r = await getReq();
    expect(r.status).toBe(200);
    expect(canActMock).not.toHaveBeenCalled();
  });
});

describe("the composed dossier (HANDLE-keyed, no identity/repos)", () => {
  it("assembles account + check-ins + quiz + class history + participation", async () => {
    const r = await getReq();
    expect(r.status).toBe(200);
    const body = await r.json();

    expect(body.account.handle).toBe("S-JT1234");
    expect(body.student).toBeUndefined(); // no identity-era "student" object
    expect(body.repos).toBeUndefined(); // per-student provisioning is gone
    expect(JSON.stringify(body)).not.toContain("github");
    expect(body.checkins[0].status).toBe("struggling");

    expect(body.quiz.attempts).toHaveLength(2);
    expect(body.quiz.latest.module.quiz_number).toBe(2);
    expect(body.quiz.latest.items).toHaveLength(1);

    expect(body.class_history).toHaveLength(1);
    expect(body.class_history[0].submitted).toBe(true);

    expect(body.participation).toMatchObject({
      quiz_attempts: 2,
      quiz_items_committed: 17,
      class_submissions: 1,
      in_class: { submitted: 8, held: 10, rate: 0.8 },
      current_quiz: { quiz_number: 2, committed: 7, required: 10 },
    });
  });

  it("no section → no in-class rate / current quiz (null, never NaN)", async () => {
    getAccountMock.mockResolvedValue({ ...ACCOUNT, section_id: null });
    const r = await getReq();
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
    const r = await getReq();
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("SECRET");
  });
});

describe("POST scrub actions (guarded by scope; content-clears)", () => {
  it("401 before any action", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const r = await postReq({ action: "note", note: "x" });
    expect(r.status).toBe(401);
    expect(setNoteMock).not.toHaveBeenCalled();
  });

  it("out-of-scope account → SAME 404 as nonexistent, before any write", async () => {
    getAccountMock.mockResolvedValueOnce(null);
    const notFound = await postReq({ action: "note", note: "x" });
    const notFoundBody = await notFound.json();
    expect(notFound.status).toBe(404);

    canActMock.mockResolvedValue(false);
    const r = await postReq({ action: "note", note: "x" });
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual(notFoundBody);
    expect(setNoteMock).not.toHaveBeenCalled();
  });

  it("note: saves + returns the stored note", async () => {
    const r = await postReq({ action: "note", note: "handles only" });
    expect(r.status).toBe(200);
    expect(setNoteMock).toHaveBeenCalledWith("ps", "acc-1", "handles only");
    expect((await r.json()).instructor_note).toBe("saved note");
  });

  it("redact_checkin: only when the check-in belongs to THIS account", async () => {
    const r = await postReq({ action: "redact_checkin", checkin_id: 5 });
    expect(r.status).toBe(200);
    expect(redactCheckinMock).toHaveBeenCalledWith(5);

    accountForCheckinMock.mockResolvedValueOnce("other-acc");
    const r2 = await postReq({ action: "redact_checkin", checkin_id: 9 });
    expect(r2.status).toBe(404);
  });

  it("redact_submission: only when the submission belongs to THIS account", async () => {
    const r = await postReq({ action: "redact_submission", submission_id: "sub-1" });
    expect(r.status).toBe(200);
    expect(redactSubmissionMock).toHaveBeenCalledWith("sub-1");

    accountForSubmissionMock.mockResolvedValueOnce("other-acc");
    const r2 = await postReq({ action: "redact_submission", submission_id: "sub-x" });
    expect(r2.status).toBe(404);
  });

  it("clear_answer: forwards to clearOpenAnswers; maps not_evaluable → 400", async () => {
    const r = await postReq({ action: "clear_answer", question_id: "q1" });
    expect(r.status).toBe(200);
    expect(clearOpenAnswersMock).toHaveBeenCalledWith("acc-1", "q1");

    clearOpenAnswersMock.mockResolvedValueOnce({ ok: false, error: "not_evaluable" });
    const r2 = await postReq({ action: "clear_answer", question_id: "q2" });
    expect(r2.status).toBe(400);
  });

  it("unknown action → 400", async () => {
    const r = await postReq({ action: "nope" });
    expect(r.status).toBe(400);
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
    expect(pickLatestAttempt([])).toBeNull();
  });
});
