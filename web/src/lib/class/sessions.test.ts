import { describe, it, expect, vi, beforeEach } from "vitest";
import type { QuestionRow } from "./types";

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

type Filter = { kind: "eq" | "is"; col: string; val: unknown };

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
    this.conflictCols = (opts?.onConflict ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return this;
  }
  eq(col: string, val: unknown) { this.filters.push({ kind: "eq", col, val }); return this; }
  is(col: string, val: unknown) { this.filters.push({ kind: "is", col, val }); return this; }
  order() { return this; }
  limit() { return this; }

  private match(r: Row): boolean {
    return this.filters.every((f) =>
      f.kind === "is" ? (f.val === null ? r[f.col] == null : r[f.col] === f.val) : r[f.col] === f.val
    );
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
    const hit = this.rows
      .filter((r) => this.match(r))
      .sort((a, b) => ((a.opened_at as string) < (b.opened_at as string) ? 1 : -1)); // opened_at desc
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
import { openSession, getOpenSessionRow, upsertSubmission } from "./sessions";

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
});
