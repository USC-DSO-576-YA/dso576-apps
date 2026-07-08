import { describe, it, expect, vi, beforeEach } from "vitest";
import type { QuestionRow, SessionRow } from "./types";

// A minimal in-memory fake of the Supabase query builder — just enough of the
// chain that openSession() / getOpenSessionRow() / upsertSubmission() use, over
// per-table row arrays. Ported from in_class_work_app sessions.test.ts and
// extended: submissions are now keyed on (session_id, student_id) (plan §5a),
// so the fake also implements upsert() to verify that key + the
// finalize-doesn't-get-clobbered rule.
//
// The point of the session tests is SECTION ISOLATION: opening section A must
// close only A's open row and leave B's live row untouched.

interface Row {
  id: string;
  [k: string]: unknown;
}

let tables: Record<string, Row[]> = {};
let idCounter = 0;
// Every upsert payload, captured verbatim (T4: the autosave payload must OMIT
// submitted_at — conflict-update only touches provided columns).
let upsertPayloads: Record<string, unknown>[] = [];
// Every .in() filter, captured verbatim (listSessions must scope its
// submission-count read to the returned sessions' ids — never a full drain).
let inCalls: [string, unknown[]][] = [];

type Filter = { kind: "eq" | "is" | "in" | "gte"; col: string; val: unknown };

class FakeBuilder {
  private op: "select" | "update" | "insert" | "upsert" = "select";
  private payload: Record<string, unknown> = {};
  private conflictCols: string[] = [];
  private filters: Filter[] = [];
  private returnRows = false;

  constructor(private rows: Row[]) {}

  select() { this.returnRows = true; if (this.op === "select") this.op = "select"; return this; }
  update(payload: Record<string, unknown>) { this.op = "update"; this.payload = payload; return this; }
  insert(payload: Record<string, unknown>) { this.op = "insert"; this.payload = payload; return this; }
  upsert(payload: Record<string, unknown>, opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = payload;
    upsertPayloads.push(payload);
    this.conflictCols = (opts?.onConflict ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return this;
  }
  eq(col: string, val: unknown) { this.filters.push({ kind: "eq", col, val }); return this; }
  gte(col: string, val: unknown) { this.filters.push({ kind: "gte", col, val }); return this; }
  is(col: string, val: unknown) { this.filters.push({ kind: "is", col, val }); return this; }
  in(col: string, vals: unknown[]) {
    this.filters.push({ kind: "in", col, val: vals });
    inCalls.push([col, vals]);
    return this;
  }
  /** Just enough of PostgREST or-syntax for loadSectionsForApi (exportSessionCsv). */
  or() { return this; }
  order() { return this; }
  limit() { return this; }
  range(from: number, to: number) { this.window = [from, to]; return this; }
  private window: [number, number] | null = null;

  private match(r: Row): boolean {
    return this.filters.every((f) => {
      if (f.kind === "is") return f.val === null ? r[f.col] == null : r[f.col] === f.val;
      if (f.kind === "in") return (f.val as unknown[]).includes(r[f.col]);
      if (f.kind === "gte") return String(r[f.col]) >= String(f.val); // ISO timestamps compare lexically
      return r[f.col] === f.val;
    });
  }

  private run(): { data: Row[] | Row | null; error: null } {
    if (this.op === "insert") {
      const row: Row = { id: `row-${++idCounter}`, closed_at: null, ...this.payload } as Row;
      this.rows.push(row);
      return { data: this.returnRows ? row : null, error: null };
    }
    if (this.op === "upsert") {
      const existing = this.rows.find((r) =>
        this.conflictCols.every((c) => r[c] === this.payload[c])
      );
      if (existing) {
        // Conflict-update semantics: only the provided columns are touched.
        Object.assign(existing, this.payload);
        return { data: this.returnRows ? existing : null, error: null };
      }
      const row: Row = { id: `row-${++idCounter}`, submitted_at: null, ...this.payload } as Row;
      this.rows.push(row);
      return { data: this.returnRows ? row : null, error: null };
    }
    if (this.op === "update") {
      const hit = this.rows.filter((r) => this.match(r));
      for (const r of hit) Object.assign(r, this.payload);
      return { data: this.returnRows ? hit[0] ?? null : null, error: null };
    }
    let hit = this.rows
      .filter((r) => this.match(r))
      .sort((a, b) => ((a.opened_at as string) < (b.opened_at as string) ? 1 : -1)); // opened_at desc
    if (this.window) hit = hit.slice(this.window[0], this.window[1] + 1);
    return { data: hit, error: null };
  }

  single() { const { data, error } = this.run(); return Promise.resolve({ data: Array.isArray(data) ? data[0] ?? null : data, error }); }
  maybeSingle() { const d = this.run().data; return Promise.resolve({ data: Array.isArray(d) ? d[0] ?? null : d, error: null }); }
  then(resolve: (v: { data: unknown; error: null }) => unknown) {
    const { data, error } = this.run();
    return Promise.resolve(resolve({ data, error }));
  }
}

vi.mock("../db", () => ({
  getServiceClient: () => ({
    from: (table: string) => {
      tables[table] ??= [];
      return new FakeBuilder(tables[table]);
    },
  }),
}));

// Import AFTER the mock is registered.
import {
  openSession,
  getOpenSessionRow,
  upsertSubmission,
  listSessions,
  listSectionStudents,
  listSubmissionsWithStudents,
  listSubmissionIndex,
  exportSessionCsv,
} from "./sessions";

const question: QuestionRow = {
  id: "q1",
  slug: "reflect",
  title: "Reflection",
  prompt: "Why?",
  inputs: null,
  fields: [{ id: "response", type: "text", label: "Your response", required: true }],
  default_minutes: 5,
  sort_order: 0,
  archived: false,
};

beforeEach(() => {
  idCounter = 0;
  upsertPayloads = [];
  inCalls = [];
  tables = {
    icw_sessions: [
      { id: "A1", section_id: "mon_wed", closed_at: null, opened_at: "2026-09-01T10:00:00.000Z" },
      { id: "B1", section_id: "ya_a", closed_at: null, opened_at: "2026-09-01T10:05:00.000Z" },
    ],
    icw_submissions: [],
  };
});

describe("openSession — per-section isolation", () => {
  it("opening section A closes only A's open row, leaving B's live row untouched", async () => {
    const now = Date.parse("2026-09-01T12:00:00.000Z");
    const opened = await openSession(question, 5, now, "mon_wed", "run-A");

    // The new row is for A and open.
    expect(opened.section_id).toBe("mon_wed");
    expect(opened.closed_at).toBeNull();

    // A's previous open row (A1) is now closed.
    expect(tables.icw_sessions.find((r) => r.id === "A1")!.closed_at).not.toBeNull();

    // B's live row (B1) is STILL open — untouched by A's open.
    expect(tables.icw_sessions.find((r) => r.id === "B1")!.closed_at).toBeNull();
  });

  it("getOpenSessionRow returns each section's own open row after an A open", async () => {
    const now = Date.parse("2026-09-01T12:00:00.000Z");
    const opened = await openSession(question, 5, now, "mon_wed", "run-A");

    const liveA = await getOpenSessionRow("mon_wed");
    const liveB = await getOpenSessionRow("ya_a");

    expect(liveA!.id).toBe(opened.id); // newest open row for A
    expect(liveB!.id).toBe("B1"); // B unchanged
  });

  it("requires a section_id (NOT NULL — even the ad-hoc path)", async () => {
    await expect(openSession(question, 5, Date.now(), "", "x")).rejects.toThrow(/section_required/);
  });
});

describe("upsertSubmission — keyed on (session_id, student_id) (plan §5a)", () => {
  const now = Date.parse("2026-09-01T12:01:00.000Z");

  it("autosave then re-autosave keeps ONE row per (session, student)", async () => {
    await upsertSubmission({ session_id: "A1", student_id: "stu-1", responses: { r: "a" }, finalize: false, now });
    const again = await upsertSubmission({ session_id: "A1", student_id: "stu-1", responses: { r: "ab" }, finalize: false, now: now + 1000 });

    expect(tables.icw_submissions).toHaveLength(1);
    expect(again.student_id).toBe("stu-1");
    expect(again.responses).toEqual({ r: "ab" });
    expect(again.submitted_at).toBeNull(); // never finalized
  });

  it("different students in the same session get separate rows", async () => {
    await upsertSubmission({ session_id: "A1", student_id: "stu-1", responses: { r: "a" }, finalize: false, now });
    await upsertSubmission({ session_id: "A1", student_id: "stu-2", responses: { r: "b" }, finalize: false, now });
    expect(tables.icw_submissions).toHaveLength(2);
  });

  it("a later autosave does NOT clobber an earlier finalize's submitted_at", async () => {
    const finalized = await upsertSubmission({ session_id: "A1", student_id: "stu-1", responses: { r: "final" }, finalize: true, now });
    expect(finalized.submitted_at).toBe(new Date(now).toISOString());

    const after = await upsertSubmission({ session_id: "A1", student_id: "stu-1", responses: { r: "final tweak" }, finalize: false, now: now + 5000 });
    expect(after.submitted_at).toBe(new Date(now).toISOString()); // untouched
    expect(after.responses).toEqual({ r: "final tweak" });
  });

  it("T4: the autosave upsert payload OMITS submitted_at entirely (never null-clears)", async () => {
    await upsertSubmission({ session_id: "A1", student_id: "stu-1", responses: { r: "final" }, finalize: true, now });
    await upsertSubmission({ session_id: "A1", student_id: "stu-1", responses: { r: "tweak" }, finalize: false, now: now + 5000 });

    expect(upsertPayloads).toHaveLength(2);
    // Finalize: submitted_at present and stamped.
    expect(upsertPayloads[0]).toHaveProperty("submitted_at", new Date(now).toISOString());
    // Autosave: the KEY must be absent — sending submitted_at: null would
    // clear a finalize under real conflict-update semantics.
    expect(Object.keys(upsertPayloads[1])).not.toContain("submitted_at");
  });
});

describe("listSessions — counts scoped to the returned sessions", () => {
  beforeEach(() => {
    tables.icw_submissions = [
      { id: "s1", session_id: "A1", student_id: "stu-1" },
      { id: "s2", session_id: "A1", student_id: "stu-2" },
      { id: "s3", session_id: "B1", student_id: "stu-3" },
    ];
  });

  it("scoped admin: only their sections' sessions, and the submission read is .in()-scoped to those ids", async () => {
    const out = await listSessions(["mon_wed"]);
    expect(out.map((s) => s.id)).toEqual(["A1"]);
    expect(out[0].submission_count).toBe(2);

    // The count query must target ONLY the returned sessions' ids — never
    // drain the whole icw_submissions table (other sections' rows).
    const subScopes = inCalls.filter(([col]) => col === "session_id");
    expect(subScopes).toEqual([["session_id", ["A1"]]]);
  });

  it("super-admin (null) lists every section's sessions with per-session counts", async () => {
    const out = await listSessions(null);
    const byId = new Map(out.map((s) => [s.id, s.submission_count]));
    expect(byId.get("A1")).toBe(2);
    expect(byId.get("B1")).toBe(1);
  });

  it("scoped admin with NO sections → [] without querying submissions", async () => {
    expect(await listSessions([])).toEqual([]);
    expect(inCalls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// PREVIEW-student rules (2026-07-07 preview mode): the live monitor SHOWS
// preview submissions (marked is_preview), but the roster/non-submitter math
// and the CSV export exclude them entirely.
// ---------------------------------------------------------------------------

describe("preview students in the class area", () => {
  const SESSION: SessionRow = {
    id: "A1",
    question_id: "q1",
    question_slug: "reflect",
    question_title: "Reflection",
    question_prompt: "Why?",
    inputs: null,
    fields: [{ id: "response", type: "text", label: "Your response", required: true }],
    section_id: "mon_wed",
    label: "run-A",
    opened_at: "2026-09-01T10:00:00.000Z",
    closes_at: "2026-09-01T10:10:00.000Z",
    closed_at: "2026-09-01T10:10:00.000Z",
  };

  beforeEach(() => {
    tables.students = [
      {
        id: "stu-real",
        name: "Ada Lovelace",
        email: "ada@usc.edu",
        section_id: "mon_wed",
        preview_owner: null,
      },
      {
        id: "stu-prev",
        name: "Peng (preview)",
        email: null,
        section_id: "mon_wed",
        preview_owner: "ps",
      },
      {
        id: "stu-other",
        name: "Bea Other",
        email: "bea@usc.edu",
        section_id: "ya_a",
        preview_owner: null,
      },
    ];
    tables.sections = [
      {
        id: "mon_wed",
        label: "Peng — Mon/Wed 12:30pm",
        instructor_id: "ps",
        meeting_days: "mon_wed",
        meeting_time: "12:30",
        enrollment_open: true,
        instructors: { name: "Peng Shi", github_org: null },
      },
    ];
    tables.icw_submissions = [
      {
        id: "sub-real",
        session_id: "A1",
        student_id: "stu-real",
        responses: { response: "real answer" },
        submitted_at: "2026-09-01T10:05:00.000Z",
        updated_at: "2026-09-01T10:05:00.000Z",
        students: { name: "Ada Lovelace", email: "ada@usc.edu", preview_owner: null },
      },
      {
        id: "sub-prev",
        session_id: "A1",
        student_id: "stu-prev",
        responses: { response: "preview answer" },
        submitted_at: "2026-09-01T10:06:00.000Z",
        updated_at: "2026-09-01T10:06:00.000Z",
        students: { name: "Peng (preview)", email: null, preview_owner: "ps" },
      },
    ];
  });

  it("listSectionStudents EXCLUDES preview students (non-submitters + roster_count)", async () => {
    const roster = await listSectionStudents("mon_wed");
    expect(roster.map((r) => r.id)).toEqual(["stu-real"]);
  });

  it("listSubmissionsWithStudents carries is_preview from the students join", async () => {
    const subs = await listSubmissionsWithStudents("A1");
    const real = subs.find((s) => s.student_id === "stu-real")!;
    const prev = subs.find((s) => s.student_id === "stu-prev")!;
    expect(real.is_preview).toBe(false);
    expect(real.student_name).toBe("Ada Lovelace");
    expect(prev.is_preview).toBe(true); // shown in the monitor, marked
    expect(prev.student_name).toBe("Peng (preview)");
  });

  it("listSubmissionsWithStudents with `since` returns only rows at/after the cursor (GTE — boundary re-sent)", async () => {
    // sub-real @10:05, sub-prev @10:06. Cursor = 10:05 (the max the client saw
    // when only sub-real existed): GTE re-sends the boundary row AND picks up
    // the newer one — a strict GT could miss a same-millisecond commit.
    const subs = await listSubmissionsWithStudents("A1", "2026-09-01T10:05:00.000Z");
    expect(subs.map((s) => s.student_id).sort()).toEqual(["stu-prev", "stu-real"]);
    const later = await listSubmissionsWithStudents("A1", "2026-09-01T10:05:30.000Z");
    expect(later.map((s) => s.student_id)).toEqual(["stu-prev"]);
    // A cursor past everything → empty (nothing changed).
    expect(await listSubmissionsWithStudents("A1", "2026-09-01T10:07:00.000Z")).toEqual([]);
  });

  it("listSubmissionIndex returns the lean rows (ids + updated_at + is_preview, NO responses)", async () => {
    const index = await listSubmissionIndex("A1");
    expect(index).toHaveLength(2);
    const real = index.find((i) => i.student_id === "stu-real")!;
    const prev = index.find((i) => i.student_id === "stu-prev")!;
    expect(real).toEqual({
      student_id: "stu-real",
      updated_at: "2026-09-01T10:05:00.000Z",
      is_preview: false,
    });
    expect(prev.is_preview).toBe(true);
    expect(Object.keys(real)).not.toContain("responses");
  });

  it("exportSessionCsv EXCLUDES preview rows (grading artifact — counted nowhere)", async () => {
    const csv = await exportSessionCsv(SESSION, Date.parse("2026-09-01T11:00:00.000Z"));
    expect(csv).toContain("Ada Lovelace");
    expect(csv).toContain("real answer");
    expect(csv).not.toContain("Peng (preview)");
    expect(csv).not.toContain("preview answer");
    // Section + instructor columns still resolve for the kept rows.
    expect(csv).toContain("Peng — Mon/Wed 12:30pm");
  });
});
