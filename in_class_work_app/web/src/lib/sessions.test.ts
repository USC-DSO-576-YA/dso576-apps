import { describe, it, expect, vi, beforeEach } from "vitest";
import type { QuestionRow } from "./types";

// A minimal in-memory fake of the Supabase query builder — just enough of the
// chain that openSession() and getOpenSessionRow() use, over a shared rows array.
// The point is to verify SECTION ISOLATION: opening section A must close only
// A's open row and leave B's live row untouched (§3.3 / §9 "neither closes the
// other").

interface Row {
  id: string;
  section_id: string;
  closed_at: string | null;
  opened_at: string;
  [k: string]: unknown;
}

let rows: Row[] = [];
let idCounter = 0;

type Filter = { kind: "eq" | "is"; col: string; val: unknown };

class FakeBuilder {
  private op: "select" | "update" | "insert" = "select";
  private payload: Record<string, unknown> = {};
  private filters: Filter[] = [];
  private returnRows = false;

  select() { this.returnRows = true; if (this.op !== "update" && this.op !== "insert") this.op = "select"; return this; }
  update(payload: Record<string, unknown>) { this.op = "update"; this.payload = payload; return this; }
  insert(payload: Record<string, unknown>) { this.op = "insert"; this.payload = payload; return this; }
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
      const row: Row = {
        id: `sess-${++idCounter}`,
        closed_at: null,
        ...(this.payload as Record<string, unknown>),
      } as Row;
      rows.push(row);
      return { data: this.returnRows ? row : null, error: null };
    }
    if (this.op === "update") {
      const hit = rows.filter((r) => this.match(r));
      for (const r of hit) Object.assign(r, this.payload);
      return { data: this.returnRows ? hit[0] ?? null : null, error: null };
    }
    const hit = rows
      .filter((r) => this.match(r))
      .sort((a, b) => (a.opened_at < b.opened_at ? 1 : -1)); // opened_at desc
    return { data: hit, error: null };
  }

  single() { const { data, error } = this.run(); return Promise.resolve({ data: Array.isArray(data) ? data[0] ?? null : data, error }); }
  maybeSingle() { const d = this.run().data; return Promise.resolve({ data: Array.isArray(d) ? d[0] ?? null : d, error: null }); }
  then(resolve: (v: { data: unknown; error: null }) => unknown) {
    const { data, error } = this.run();
    return Promise.resolve(resolve({ data, error }));
  }
}

vi.mock("./supabase", () => ({
  getServiceClient: () => ({ from: () => new FakeBuilder() }),
}));

// Import AFTER the mock is registered.
import { openSession, getOpenSessionRow } from "./sessions";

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
  rows = [
    { id: "A1", section_id: "mon_wed", closed_at: null, opened_at: "2026-09-01T10:00:00.000Z" },
    { id: "B1", section_id: "ya_a", closed_at: null, opened_at: "2026-09-01T10:05:00.000Z" },
  ];
});

describe("openSession — per-section isolation (§3.3)", () => {
  it("opening section A closes only A's open row, leaving B's live row untouched", async () => {
    const now = Date.parse("2026-09-01T12:00:00.000Z");
    const opened = await openSession(question, 5, now, "mon_wed", "run-A");

    // The new row is for A and open.
    expect(opened.section_id).toBe("mon_wed");
    expect(opened.closed_at).toBeNull();

    // A's previous open row (A1) is now closed.
    expect(rows.find((r) => r.id === "A1")!.closed_at).not.toBeNull();

    // B's live row (B1) is STILL open — untouched by A's open.
    expect(rows.find((r) => r.id === "B1")!.closed_at).toBeNull();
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
