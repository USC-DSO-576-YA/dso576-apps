import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Admin /api/admin/class/* (Live Class tab) route tests: requireAdmin is the
// FIRST line of every handler (no cookie → 401 before any lib call), section
// scope is enforced on every section-targeted verb (ps cannot touch ya's
// sections and vice versa; 'all' can), the open→extend→close flow works with a
// mocked DB layer, and the CSV export streams exportSessionCsv's content.
// lib/class + core/sections are mocked; their own logic has its own suites.

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const canActMock = vi.fn();
const scopedSectionsMock = vi.fn();
const scopedSectionIdsMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  canActOnSection: (scope: string, id: string) => canActMock(scope, id),
  scopedSections: (scope: string) => scopedSectionsMock(scope),
  scopedSectionIds: (scope: string) => scopedSectionIdsMock(scope),
}));

const getOpenSessionRowMock = vi.fn();
const openSessionMock = vi.fn();
const extendSessionMock = vi.fn();
const closeOpenSessionMock = vi.fn();
const getSessionMock = vi.fn();
const listSessionsMock = vi.fn();
const listSubsWithStudentsMock = vi.fn();
const listSubmissionIndexMock = vi.fn();
const listSectionStudentsMock = vi.fn();
const exportSessionCsvMock = vi.fn();
vi.mock("@/lib/class/sessions", () => ({
  getOpenSessionRow: (...a: unknown[]) => getOpenSessionRowMock(...a),
  openSession: (...a: unknown[]) => openSessionMock(...a),
  extendSession: (...a: unknown[]) => extendSessionMock(...a),
  closeOpenSession: (...a: unknown[]) => closeOpenSessionMock(...a),
  getSession: (...a: unknown[]) => getSessionMock(...a),
  listSessions: (...a: unknown[]) => listSessionsMock(...a),
  listSubmissionsWithStudents: (...a: unknown[]) => listSubsWithStudentsMock(...a),
  listSubmissionIndex: (...a: unknown[]) => listSubmissionIndexMock(...a),
  listSectionStudents: (...a: unknown[]) => listSectionStudentsMock(...a),
  exportSessionCsv: (...a: unknown[]) => exportSessionCsvMock(...a),
}));

const listQuestionsMock = vi.fn();
const getQuestionMock = vi.fn();
vi.mock("@/lib/class/questions", () => ({
  listQuestions: (...a: unknown[]) => listQuestionsMock(...a),
  getQuestion: (...a: unknown[]) => getQuestionMock(...a),
}));

import { GET as STATE } from "./state/route";
import { POST as OPEN } from "./open/route";
import { POST as EXTEND } from "./extend/route";
import { POST as CLOSE } from "./close/route";
import { GET as SESSIONS } from "./sessions/route";
import { GET as SUBMISSIONS } from "./submissions/route";
import { GET as EXPORT } from "./export/route";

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

const QUESTION = {
  id: "q1",
  slug: "reflection",
  title: "Reflection",
  prompt: "How did it go?",
  inputs: null,
  fields: [{ id: "response", type: "text", label: "Your response", required: true }],
  default_minutes: 5,
  sort_order: 1,
  archived: false,
};

function sessionRow(over: Record<string, unknown> = {}) {
  return {
    id: "s1",
    question_id: "q1",
    question_slug: "reflection",
    question_title: "Reflection",
    question_prompt: "How did it go?",
    inputs: null,
    fields: QUESTION.fields,
    section_id: "ya_a",
    label: "06-25-reflection",
    opened_at: "2026-07-06T17:00:00.000Z",
    closes_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    closed_at: null,
    ...over,
  };
}

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ya" });
  canActMock.mockReset().mockResolvedValue(true);
  scopedSectionsMock
    .mockReset()
    .mockResolvedValue([{ id: "ya_a", label: "Section A", instructor_id: "ya", instructor_name: "Yeganeh" }]);
  scopedSectionIdsMock.mockReset().mockResolvedValue(["ya_a"]);
  getOpenSessionRowMock.mockReset().mockResolvedValue(null);
  openSessionMock.mockReset().mockResolvedValue(sessionRow());
  extendSessionMock.mockReset().mockResolvedValue(sessionRow());
  closeOpenSessionMock.mockReset().mockResolvedValue(sessionRow({ closed_at: "2026-07-06T17:05:00.000Z" }));
  getSessionMock.mockReset().mockResolvedValue(sessionRow());
  listSessionsMock.mockReset().mockResolvedValue([]);
  listSubsWithStudentsMock.mockReset().mockResolvedValue([]);
  listSubmissionIndexMock.mockReset().mockResolvedValue([]);
  listSectionStudentsMock.mockReset().mockResolvedValue([]);
  exportSessionCsvMock.mockReset().mockResolvedValue("student_name\r\n");
  listQuestionsMock.mockReset().mockResolvedValue([QUESTION]);
  getQuestionMock.mockReset().mockResolvedValue(QUESTION);
});

describe("requireAdmin is the FIRST line of every /api/admin/class handler", () => {
  it("no/invalid admin cookie → 401, no lib call", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const responses = await Promise.all([
      STATE(get("/api/admin/class/state?section=ya_a")),
      OPEN(post("/api/admin/class/open", { section_id: "ya_a", question_id: "q1", minutes: 5 })),
      EXTEND(post("/api/admin/class/extend", { section_id: "ya_a", minutes: 2 })),
      CLOSE(post("/api/admin/class/close", { section_id: "ya_a" })),
      SESSIONS(get("/api/admin/class/sessions")),
      SUBMISSIONS(get("/api/admin/class/submissions?session=s1")),
      EXPORT(get("/api/admin/class/export?session=s1")),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "unauthorized" });
    }
    expect(openSessionMock).not.toHaveBeenCalled();
    expect(extendSessionMock).not.toHaveBeenCalled();
    expect(closeOpenSessionMock).not.toHaveBeenCalled();
    expect(listSessionsMock).not.toHaveBeenCalled();
    expect(exportSessionCsvMock).not.toHaveBeenCalled();
    expect(listQuestionsMock).not.toHaveBeenCalled();
  });
});

describe("section scope is enforced on every section-targeted verb", () => {
  it("ps cannot open/extend/close/inspect ya's section → 403, session layer untouched", async () => {
    requireAdminMock.mockReturnValue({ scope: "ps" });
    canActMock.mockResolvedValue(false); // ya_a is not ps's
    const responses = await Promise.all([
      STATE(get("/api/admin/class/state?section=ya_a")),
      OPEN(post("/api/admin/class/open", { section_id: "ya_a", question_id: "q1", minutes: 5 })),
      EXTEND(post("/api/admin/class/extend", { section_id: "ya_a", minutes: 2 })),
      CLOSE(post("/api/admin/class/close", { section_id: "ya_a" })),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(403);
      expect(await r.json()).toEqual({ error: "forbidden" });
    }
    expect(canActMock).toHaveBeenCalledWith("ps", "ya_a");
    expect(getOpenSessionRowMock).not.toHaveBeenCalled();
    expect(openSessionMock).not.toHaveBeenCalled();
    expect(extendSessionMock).not.toHaveBeenCalled();
    expect(closeOpenSessionMock).not.toHaveBeenCalled();
  });

  it("the super-admin ('all') passes the same check", async () => {
    requireAdminMock.mockReturnValue({ scope: "all" });
    canActMock.mockResolvedValue(true);
    const r = await OPEN(
      post("/api/admin/class/open", { section_id: "ya_a", question_id: "q1", minutes: 5 })
    );
    expect(r.status).toBe(200);
    expect(canActMock).toHaveBeenCalledWith("all", "ya_a");
    expect(openSessionMock).toHaveBeenCalled();
  });

  it("submissions + export enforce scope against the SESSION's section (id guessing)", async () => {
    requireAdminMock.mockReturnValue({ scope: "ps" });
    canActMock.mockResolvedValue(false);
    const r1 = await SUBMISSIONS(get("/api/admin/class/submissions?session=s1"));
    const r2 = await EXPORT(get("/api/admin/class/export?session=s1"));
    expect(r1.status).toBe(403);
    expect(r2.status).toBe(403);
    expect(canActMock).toHaveBeenCalledWith("ps", "ya_a");
    expect(listSubsWithStudentsMock).not.toHaveBeenCalled();
    expect(exportSessionCsvMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/class/state", () => {
  it("without ?section returns the scope-filtered sections + the bank", async () => {
    const r = await STATE(get("/api/admin/class/state"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(scopedSectionsMock).toHaveBeenCalledWith("ya");
    expect(body.sections).toHaveLength(1);
    expect(body.questions).toHaveLength(1);
    expect(body.live).toBeNull();
    expect(getOpenSessionRowMock).not.toHaveBeenCalled();
  });

  it("with an in-scope live session returns the live payload", async () => {
    getOpenSessionRowMock.mockResolvedValue(sessionRow());
    const r = await STATE(get("/api/admin/class/state?section=ya_a"));
    const body = await r.json();
    expect(body.live).toMatchObject({ session_id: "s1", section_id: "ya_a", title: "Reflection" });
  });

  it("an expired-but-not-closed session is NOT live", async () => {
    getOpenSessionRowMock.mockResolvedValue(
      sessionRow({ closes_at: new Date(Date.now() - 60_000).toISOString() })
    );
    const r = await STATE(get("/api/admin/class/state?section=ya_a"));
    expect((await r.json()).live).toBeNull();
  });
});

describe("open → extend → close flow (mocked DB)", () => {
  it("open: validates minutes, loads the question, opens for the section", async () => {
    const r = await OPEN(
      post("/api/admin/class/open", {
        section_id: "ya_a",
        question_id: "q1",
        minutes: 7.4,
        label: "  run-1  ",
      })
    );
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(getQuestionMock).toHaveBeenCalledWith("q1");
    expect(openSessionMock).toHaveBeenCalledWith(QUESTION, 7, expect.any(Number), "ya_a", "run-1");
    expect(body.session).toMatchObject({ session_id: "s1", section_id: "ya_a" });
  });

  it("open: a blank ad-hoc box builds a synthetic question (null-id, one text field)", async () => {
    const r = await OPEN(
      post("/api/admin/class/open", {
        section_id: "ya_a",
        blank: true,
        title: "Discussion response",
        minutes: 5,
      })
    );
    expect(r.status).toBe(200);
    const q = openSessionMock.mock.calls[0][0] as {
      id: string;
      title: string;
      fields: { type: string }[];
    };
    expect(q.id).toBe("");
    expect(q.title).toBe("Discussion response");
    expect(q.fields).toHaveLength(1);
    expect(getQuestionMock).not.toHaveBeenCalled();
  });

  it("open: bad minutes → 400; archived/unknown question → 404; race → 409", async () => {
    const bad = await OPEN(
      post("/api/admin/class/open", { section_id: "ya_a", question_id: "q1", minutes: 0 })
    );
    expect(bad.status).toBe(400);

    getQuestionMock.mockResolvedValue(null);
    const gone = await OPEN(
      post("/api/admin/class/open", { section_id: "ya_a", question_id: "qX", minutes: 5 })
    );
    expect(gone.status).toBe(404);

    getQuestionMock.mockResolvedValue(QUESTION);
    openSessionMock.mockRejectedValue(new Error("already_open"));
    const race = await OPEN(
      post("/api/admin/class/open", { section_id: "ya_a", question_id: "q1", minutes: 5 })
    );
    expect(race.status).toBe(409);
    expect(await race.json()).toEqual({ error: "already_open" });
  });

  it("extend: forwards rounded minutes; 404 when nothing is live", async () => {
    const r = await EXTEND(post("/api/admin/class/extend", { section_id: "ya_a", minutes: 2 }));
    expect(r.status).toBe(200);
    expect(extendSessionMock).toHaveBeenCalledWith(2, expect.any(Number), "ya_a");
    expect((await r.json()).closes_at).toBeTruthy();

    extendSessionMock.mockResolvedValue(null);
    const none = await EXTEND(post("/api/admin/class/extend", { section_id: "ya_a", minutes: 2 }));
    expect(none.status).toBe(404);
  });

  it("close: closes the section's open session; 404 when nothing is open", async () => {
    const r = await CLOSE(post("/api/admin/class/close", { section_id: "ya_a" }));
    expect(r.status).toBe(200);
    expect(closeOpenSessionMock).toHaveBeenCalledWith(expect.any(Number), "ya_a");
    expect((await r.json()).closed_at).toBeTruthy();

    closeOpenSessionMock.mockResolvedValue(null);
    const none = await CLOSE(post("/api/admin/class/close", { section_id: "ya_a" }));
    expect(none.status).toBe(404);
  });
});

describe("GET /api/admin/class/sessions", () => {
  it("passes the caller's scoped section ids (null = super-admin) and flags live rows", async () => {
    listSessionsMock.mockResolvedValue([
      { ...sessionRow(), submission_count: 3 },
      {
        ...sessionRow({ id: "s0", closed_at: "2026-07-01T00:00:00.000Z" }),
        submission_count: 12,
      },
    ]);
    const r = await SESSIONS(get("/api/admin/class/sessions"));
    const body = await r.json();
    expect(scopedSectionIdsMock).toHaveBeenCalledWith("ya");
    expect(listSessionsMock).toHaveBeenCalledWith(["ya_a"]);
    expect(body.sessions[0]).toMatchObject({ id: "s1", live: true, submission_count: 3 });
    expect(body.sessions[1]).toMatchObject({ id: "s0", live: false, submission_count: 12 });
  });
});

describe("GET /api/admin/class/submissions (live monitor)", () => {
  it("returns fields WITH correct_choice, responses, and non-submitters = roster − submitters", async () => {
    getSessionMock.mockResolvedValue(
      sessionRow({
        fields: [
          {
            id: "pick",
            type: "mcq",
            label: "Pick one",
            required: true,
            choices: [
              { id: "a", text: "Yes" },
              { id: "b", text: "No" },
            ],
            correct_choice: "a",
          },
        ],
      })
    );
    listSubsWithStudentsMock.mockResolvedValue([
      {
        id: "sub1",
        session_id: "s1",
        student_id: "stu1",
        student_name: "Ada",
        email: "ada@usc.edu",
        responses: { pick: "a" },
        submitted_at: "2026-07-06T17:01:00.000Z",
        updated_at: "2026-07-06T17:01:00.000Z",
      },
    ]);
    listSubmissionIndexMock.mockResolvedValue([
      { student_id: "stu1", updated_at: "2026-07-06T17:01:00.000Z", is_preview: false },
    ]);
    listSectionStudentsMock.mockResolvedValue([
      { id: "stu1", name: "Ada", email: "ada@usc.edu" },
      { id: "stu2", name: "Grace", email: "grace@usc.edu" },
    ]);

    const r = await SUBMISSIONS(get("/api/admin/class/submissions?session=s1"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(listSectionStudentsMock).toHaveBeenCalledWith("ya_a");
    expect(body.fields[0].correct_choice).toBe("a");
    expect(body.submissions[0]).toMatchObject({ student_name: "Ada", submitted: true });
    expect(body.submitted_count).toBe(1);
    expect(body.roster_count).toBe(2);
    expect(body.non_submitters).toEqual([
      { student_id: "stu2", name: "Grace", email: "grace@usc.edu" },
    ]);
    // Full fetch (no ?since): the whole list travels, cursor/total ride along.
    expect(listSubsWithStudentsMock).toHaveBeenCalledWith("s1", undefined);
    expect(body.incremental).toBe(false);
    expect(body.cursor).toBe("2026-07-06T17:01:00.000Z");
    expect(body.total).toBe(1);
  });

  it("?since=<cursor> is incremental: only changed rows travel, counts/cursor/total stay authoritative", async () => {
    getSessionMock.mockResolvedValue(sessionRow({}));
    // Grace changed after the cursor; Ada didn't (she's only in the lean index).
    listSubsWithStudentsMock.mockResolvedValue([
      {
        id: "sub2",
        session_id: "s1",
        student_id: "stu2",
        student_name: "Grace",
        email: "grace@usc.edu",
        is_preview: false,
        responses: { response: "updated answer" },
        submitted_at: null,
        updated_at: "2026-07-06T17:03:00.000Z",
      },
    ]);
    listSubmissionIndexMock.mockResolvedValue([
      { student_id: "stu1", updated_at: "2026-07-06T17:01:00.000Z", is_preview: false },
      { student_id: "stu2", updated_at: "2026-07-06T17:03:00.000Z", is_preview: false },
    ]);
    listSectionStudentsMock.mockResolvedValue([
      { id: "stu1", name: "Ada", email: "ada@usc.edu" },
      { id: "stu2", name: "Grace", email: "grace@usc.edu" },
      { id: "stu3", name: "Edsger", email: "edsger@usc.edu" },
    ]);

    const since = "2026-07-06T17:01:00.000Z";
    const r = await SUBMISSIONS(
      get(`/api/admin/class/submissions?session=s1&since=${encodeURIComponent(since)}`)
    );
    expect(r.status).toBe(200);
    const body = await r.json();
    // The cursor reached the lib filter…
    expect(listSubsWithStudentsMock).toHaveBeenCalledWith("s1", since);
    // …only the changed row travels…
    expect(body.incremental).toBe(true);
    expect(body.submissions).toHaveLength(1);
    expect(body.submissions[0]).toMatchObject({ student_id: "stu2", student_name: "Grace" });
    // …while counts/non-submitters/cursor/total come from the full lean index.
    expect(body.submitted_count).toBe(2);
    expect(body.cursor).toBe("2026-07-06T17:03:00.000Z");
    expect(body.total).toBe(2);
    expect(body.non_submitters).toEqual([
      { student_id: "stu3", name: "Edsger", email: "edsger@usc.edu" },
    ]);
  });

  it("an unparseable ?since falls back to the full fetch (never a 4xx)", async () => {
    getSessionMock.mockResolvedValue(sessionRow({}));
    const r = await SUBMISSIONS(get("/api/admin/class/submissions?session=s1&since=garbage"));
    expect(r.status).toBe(200);
    expect(listSubsWithStudentsMock).toHaveBeenCalledWith("s1", undefined);
    expect((await r.json()).incremental).toBe(false);
  });

  it("the incremental path enforces the same session-section scope (403 before any read)", async () => {
    requireAdminMock.mockReturnValue({ scope: "ps" });
    canActMock.mockResolvedValue(false);
    const r = await SUBMISSIONS(
      get("/api/admin/class/submissions?session=s1&since=2026-07-06T17:01:00.000Z")
    );
    expect(r.status).toBe(403);
    expect(listSubsWithStudentsMock).not.toHaveBeenCalled();
    expect(listSubmissionIndexMock).not.toHaveBeenCalled();
  });

  it("unknown session → 404", async () => {
    getSessionMock.mockResolvedValue(null);
    const r = await SUBMISSIONS(get("/api/admin/class/submissions?session=nope"));
    expect(r.status).toBe(404);
  });

  it("PREVIEW submissions are SHOWN with is_preview but EXCLUDED from submitted_count (2026-07-07)", async () => {
    getSessionMock.mockResolvedValue(sessionRow({}));
    listSubsWithStudentsMock.mockResolvedValue([
      {
        id: "sub1",
        session_id: "s1",
        student_id: "stu1",
        student_name: "Ada",
        email: "ada@usc.edu",
        is_preview: false,
        responses: { response: "real" },
        submitted_at: "2026-07-06T17:01:00.000Z",
        updated_at: "2026-07-06T17:01:00.000Z",
      },
      {
        id: "sub-prev",
        session_id: "s1",
        student_id: "stu-prev",
        student_name: "Peng (preview)",
        email: null,
        is_preview: true,
        responses: { response: "instructor testing" },
        submitted_at: "2026-07-06T17:02:00.000Z",
        updated_at: "2026-07-06T17:02:00.000Z",
      },
    ]);
    listSubmissionIndexMock.mockResolvedValue([
      { student_id: "stu1", updated_at: "2026-07-06T17:01:00.000Z", is_preview: false },
      { student_id: "stu-prev", updated_at: "2026-07-06T17:02:00.000Z", is_preview: true },
    ]);
    // listSectionStudents itself already excludes preview students (covered in
    // lib/class/sessions.test.ts) — the roster here is real students only.
    listSectionStudentsMock.mockResolvedValue([
      { id: "stu1", name: "Ada", email: "ada@usc.edu" },
    ]);

    const r = await SUBMISSIONS(get("/api/admin/class/submissions?session=s1"));
    const body = await r.json();
    // Shown + flagged (the monitor renders the "(preview)" pill off this)…
    const prev = body.submissions.find(
      (s: { student_id: string }) => s.student_id === "stu-prev"
    );
    expect(prev).toMatchObject({ student_name: "Peng (preview)", is_preview: true });
    // …but counted nowhere: "1 of 1 responded", no preview non-submitter noise.
    expect(body.submitted_count).toBe(1);
    expect(body.roster_count).toBe(1);
    expect(body.non_submitters).toEqual([]);
  });
});

describe("GET /api/admin/class/export (CSV)", () => {
  it("streams exportSessionCsv's content as a CSV attachment named after the run label", async () => {
    exportSessionCsvMock.mockResolvedValue(
      "student_name,student_id,email,section,instructor\r\nAda,stu1,ada@usc.edu,Section A,Yeganeh\r\n"
    );
    const r = await EXPORT(get("/api/admin/class/export?session=s1"));
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/csv");
    expect(r.headers.get("Content-Disposition")).toBe(
      'attachment; filename="06-25-reflection.csv"'
    );
    const text = await r.text();
    expect(text).toContain("Ada,stu1,ada@usc.edu,Section A,Yeganeh");
    expect(exportSessionCsvMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "s1" }),
      expect.any(Number)
    );
  });

  it("falls back to date + slug when the run has no label", async () => {
    getSessionMock.mockResolvedValue(sessionRow({ label: null }));
    const r = await EXPORT(get("/api/admin/class/export?session=s1"));
    expect(r.headers.get("Content-Disposition")).toBe(
      'attachment; filename="2026-07-06-reflection.csv"'
    );
  });
});
