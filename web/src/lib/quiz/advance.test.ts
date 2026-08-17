import { describe, it, expect, vi, beforeEach } from "vitest";

// healSectionQuiz (the lazy self-heal behind /api/quiz/attempt) +
// setSectionQuiz's concurrent-safe conditional UPDATE, over an in-memory fake
// of the Supabase builder chain (homework.test.ts pattern — the real DB is
// never touched). The invariants: a behind-schedule section advances ONCE
// (one update, one 'heal' log row); equal/ahead sections and sections without
// a resolvable schedule are strict no-ops; a racer that lost the conditional
// UPDATE writes no duplicate log row.

interface Row {
  [k: string]: unknown;
}

let tables: Record<string, Row[]> = {};
let idCounter = 0;

type Filter =
  | { kind: "eq"; col: string; val: unknown }
  | { kind: "or"; expr: string };

function orMatch(expr: string, r: Row): boolean {
  return expr.split(",").some((clause) => {
    const [col, op, ...rest] = clause.split(".");
    const val = rest.join(".");
    if (op === "is" && val === "null") return r[col] == null;
    if (op === "eq") return String(r[col]) === val;
    if (op === "neq") return r[col] != null && String(r[col]) !== val;
    throw new Error(`unsupported or-clause ${clause}`);
  });
}

class FakeBuilder {
  private op: "select" | "insert" | "update" = "select";
  private payload: Row | Row[] = {};
  private filters: Filter[] = [];

  constructor(private rows: Row[]) {}

  select() {
    return this; // both the projection call and the post-update .select("id")
  }
  insert(p: Row | Row[]) {
    this.op = "insert";
    this.payload = p;
    return this;
  }
  update(p: Row) {
    this.op = "update";
    this.payload = p;
    return this;
  }
  eq(col: string, val: unknown) {
    this.filters.push({ kind: "eq", col, val });
    return this;
  }
  or(expr: string) {
    this.filters.push({ kind: "or", expr });
    return this;
  }
  order() {
    return this;
  }

  private match(r: Row): boolean {
    return this.filters.every((f) =>
      f.kind === "eq" ? r[f.col] === f.val : orMatch(f.expr, r)
    );
  }

  private run(): Row[] {
    if (this.op === "insert") {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const p of incoming) {
        const row: Row = { id: `row-${++idCounter}`, ...p };
        this.rows.push(row);
        out.push(row);
      }
      return out;
    }
    if (this.op === "update") {
      const hit = this.rows.filter((r) => this.match(r));
      for (const r of hit) Object.assign(r, this.payload as Row);
      return hit;
    }
    return this.rows.filter((r) => this.match(r));
  }

  maybeSingle() {
    return Promise.resolve({ data: this.run()[0] ?? null, error: null });
  }
  then(resolve: (v: { data: unknown; error: null }) => unknown) {
    return Promise.resolve(resolve({ data: this.run(), error: null }));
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

// Import AFTER the mock (schedule-db + core/sections share the fake client).
import { healSectionQuiz, setSectionQuiz } from "./advance";

/** Rebuild the joined module view the sections select returns. */
function setCurrentModule(sectionId: string, moduleId: string | null) {
  const sec = tables.sections.find((r) => r.id === sectionId)!;
  sec.current_module_id = moduleId;
  sec.modules = moduleId
    ? { quiz_number: tables.modules.find((m) => m.id === moduleId)!.quiz_number }
    : null;
}

beforeEach(() => {
  idCounter = 0;
  tables = {
    // Owned + prefixed since 202620: resolution reads (quiz_number, owner) and a
    // section falls back to DEFAULT_CONTENT_OWNER ('ps') when its own instructor
    // has authored no variant. These three are the default-owner banks.
    modules: [
      { id: "mod-1", quiz_number: 1, instructor_id: "ps", slug: "ps-quiz-01", label: "Quiz 1" },
      { id: "mod-2", quiz_number: 2, instructor_id: "ps", slug: "ps-quiz-02", label: "Quiz 2" },
      { id: "mod-3", quiz_number: 3, instructor_id: "ps", slug: "ps-quiz-03", label: "Quiz 3" },
    ],
    sections: [
      {
        id: "mon_wed",
        label: "Mon/Wed 12:30",
        is_real: true,
        instructor_id: "ps",
        meeting_days: "mon_wed",
        meeting_time: "12:30",
        current_module_id: "mod-2",
        modules: { quiz_number: 2 },
      },
      {
        id: "debug",
        label: "Debug",
        is_real: false,
        instructor_id: null,
        meeting_days: null,
        meeting_time: null,
        current_module_id: "mod-1",
        modules: { quiz_number: 1 },
      },
    ],
    quiz_schedule: [
      { instructor_id: "ps", meeting_days: "mon_wed", quiz_number: 1, quiz_date: "2026-08-31" },
      { instructor_id: "ps", meeting_days: "mon_wed", quiz_number: 2, quiz_date: "2026-09-09" },
      { instructor_id: "ps", meeting_days: "mon_wed", quiz_number: 3, quiz_date: "2026-09-14" },
    ],
    quiz_change_log: [],
  };
  // The joined-select fake returns rows verbatim, so the sections fixture
  // carries its modules join inline (kept in sync by setCurrentModule).
});

// A Date whose PACIFIC wall clock is past the quiz-3 advance (2026-09-14T12:30).
const AFTER_QUIZ_3 = new Date("2026-09-14T20:00:00Z"); // 13:00 PDT
// …and one before it (quiz 2 is still the scheduled quiz).
const BEFORE_QUIZ_3 = new Date("2026-09-14T18:00:00Z"); // 11:00 PDT
// Between quiz 1 (8/31) and quiz 2 (9/9): quiz 1 is TAKEN, so the set a section
// should be practising is 2 — which is what the fixture's section is already on.
const BETWEEN_QUIZ_1_AND_2 = new Date("2026-09-02T18:00:00Z"); // 11:00 PDT

describe("healSectionQuiz (lazy advance on quiz load)", () => {
  it("behind schedule → advances once and logs ONE 'heal' change row", async () => {
    const healed = await healSectionQuiz("mon_wed", AFTER_QUIZ_3);
    expect(healed).toEqual({ from_module_id: "mod-2", to_module_id: "mod-3" });
    expect(tables.sections.find((r) => r.id === "mon_wed")!.current_module_id).toBe("mod-3");
    expect(tables.quiz_change_log).toHaveLength(1);
    expect(tables.quiz_change_log[0]).toMatchObject({
      section_id: "mon_wed",
      from_quiz: 2,
      to_quiz: 3,
      trigger: "heal",
      actor: "quiz-load",
    });
  });

  it("is idempotent: a second heal after advancing is a no-op (no extra log)", async () => {
    await healSectionQuiz("mon_wed", AFTER_QUIZ_3);
    setCurrentModule("mon_wed", "mod-3"); // refresh the fake's inline join
    const again = await healSectionQuiz("mon_wed", AFTER_QUIZ_3);
    expect(again).toBeNull();
    expect(tables.quiz_change_log).toHaveLength(1);
  });

  it("equal to schedule → no-op", async () => {
    // Section is on set 2 and quiz 2 has not happened yet → nothing to do.
    expect(await healSectionQuiz("mon_wed", BETWEEN_QUIZ_1_AND_2)).toBeNull();
    expect(tables.sections.find((r) => r.id === "mon_wed")!.current_module_id).toBe("mod-2");
    expect(tables.quiz_change_log).toHaveLength(0);
  });

  // Peng, 2026-08-17: "no student who opens either at the beginning of class
  // goes to the old one, and it doesn't go too early (1 minute before class
  // starts, should still be the old ones)". The compare is minute-resolution
  // Pacific wall clock, so these two instants straddle the exact boundary.
  it("one second before class starts: still the OLD set, and no write", async () => {
    // Section is on set 2; Quiz 2 is Wed 9/9 12:30 PDT.
    // 19:29:59Z == 12:29:59 PDT — the last second of the set-2 window.
    expect(await healSectionQuiz("mon_wed", new Date("2026-09-09T19:29:59Z"))).toBeNull();
    expect(tables.sections.find((r) => r.id === "mon_wed")!.current_module_id).toBe("mod-2");
    expect(tables.quiz_change_log).toHaveLength(0);
  });

  it("at the exact second class starts: the SAME request serves the new set", async () => {
    // 19:30:00Z == 12:30:00 PDT — Quiz 2 begins, so the section owes set 3 and
    // the healing request itself gets the advanced module back (no reload).
    const healed = await healSectionQuiz("mon_wed", new Date("2026-09-09T19:30:00Z"));
    expect(healed).not.toBeNull();
    expect(healed!.to_module_id).toBe("mod-3");
    expect(tables.sections.find((r) => r.id === "mon_wed")!.current_module_id).toBe("mod-3");
    expect(tables.quiz_change_log).toHaveLength(1);
  });

  it("AHEAD of schedule → never rewinds (forward-only)", async () => {
    setCurrentModule("mon_wed", "mod-3"); // ahead: target at this moment is 2
    expect(await healSectionQuiz("mon_wed", BETWEEN_QUIZ_1_AND_2)).toBeNull();
    expect(tables.sections.find((r) => r.id === "mon_wed")!.current_module_id).toBe("mod-3");
  });

  it("no resolvable schedule (no DB rows, no code track) → no-op", async () => {
    tables.quiz_schedule = [];
    const sec = tables.sections.find((r) => r.id === "mon_wed")!;
    sec.meeting_days = "fri"; // not a MeetingDays key → no code fallback either
    expect(await healSectionQuiz("mon_wed", AFTER_QUIZ_3)).toBeNull();
    expect(tables.quiz_change_log).toHaveLength(0);
  });

  it("null meeting_time (schedule-db would skip it) → no-op, nothing written", async () => {
    tables.sections.find((r) => r.id === "mon_wed")!.meeting_time = null;
    expect(await healSectionQuiz("mon_wed", AFTER_QUIZ_3)).toBeNull();
    expect(tables.quiz_change_log).toHaveLength(0);
  });

  it("non-real (debug/shared) section and unknown/null ids → no-op", async () => {
    expect(await healSectionQuiz("debug", AFTER_QUIZ_3)).toBeNull();
    expect(await healSectionQuiz("nope", AFTER_QUIZ_3)).toBeNull();
    expect(await healSectionQuiz(null, AFTER_QUIZ_3)).toBeNull();
    expect(tables.quiz_change_log).toHaveLength(0);
  });
});

describe("setSectionQuiz conditional UPDATE (concurrent-safety)", () => {
  it("setting the ALREADY-current module updates nothing and logs nothing", async () => {
    const r = await setSectionQuiz("mon_wed", 2, { trigger: "manual", actor: "all" });
    expect(r).toMatchObject({ ok: true, from: 2, to: 2, module_id: "mod-2" });
    expect(tables.quiz_change_log).toHaveLength(0);
  });

  it("a racer that lost the flip writes NO duplicate log row", async () => {
    // First caller wins the conditional UPDATE…
    const a = await setSectionQuiz("mon_wed", 3, { trigger: "heal", actor: "quiz-load" });
    expect(a.ok).toBe(true);
    // …the racer read the same stale from=2 but its UPDATE matches 0 rows.
    const b = await setSectionQuiz("mon_wed", 3, { trigger: "heal", actor: "quiz-load" });
    expect(b.ok).toBe(true);
    expect(tables.quiz_change_log).toHaveLength(1);
  });

  it("a NULL current_module_id section still flips (the is.null arm)", async () => {
    setCurrentModule("mon_wed", null);
    const r = await setSectionQuiz("mon_wed", 1, { trigger: "manual", actor: "all" });
    expect(r).toMatchObject({ ok: true, from: null, to: 1 });
    expect(tables.sections.find((s) => s.id === "mon_wed")!.current_module_id).toBe("mod-1");
    expect(tables.quiz_change_log).toHaveLength(1);
  });
});
