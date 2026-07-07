import { describe, it, expect, vi, beforeEach } from "vitest";
import { HttpError } from "../http";

// lib/me tests (plan §4/§5b) over an in-memory fake of the Supabase builder
// chain — the REAL core/sections runs underneath against the same fake DB
// (same approach as lib/hw/homework.test.ts). Covers: profile get/upsert
// (patch-merge, validation caps), addCheckin validation + insert, listCheckins
// ordering/limit, and the latestCheckins admin feed (latest per student +
// scope filtering).

interface Row {
  [k: string]: unknown;
}

let tables: Record<string, Row[]> = {};
let idCounter = 0;

type Filter = { kind: "eq" | "is"; col: string; val: unknown };

class FakeBuilder {
  private op: "select" | "insert" | "update" | "upsert" = "select";
  private payload: Row | Row[] = {};
  private conflictCols: string[] = [];
  private ignoreDuplicates = false;
  private filters: Filter[] = [];
  private inFilters: { col: string; vals: unknown[] }[] = [];
  private orFilter: ((r: Row) => boolean) | null = null;
  private orderBys: { col: string; asc: boolean }[] = [];
  private limitN: number | null = null;

  constructor(private rows: Row[]) {}

  select() {
    return this;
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
  upsert(p: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.op = "upsert";
    this.payload = p;
    this.conflictCols = (opts?.onConflict ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    this.ignoreDuplicates = opts?.ignoreDuplicates ?? false;
    return this;
  }
  eq(col: string, val: unknown) {
    this.filters.push({ kind: "eq", col, val });
    return this;
  }
  is(col: string, val: unknown) {
    this.filters.push({ kind: "is", col, val });
    return this;
  }
  in(col: string, vals: unknown[]) {
    this.inFilters.push({ col, vals });
    return this;
  }
  /** Just enough of PostgREST or-syntax for loadSectionsForApi. */
  or(expr: string) {
    const clauses = expr.split(",").map((c) => c.split("."));
    this.orFilter = (r) =>
      clauses.some(([col, op, val]) =>
        op === "eq" ? String(r[col]) === val : r[col] == null
      );
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBys.push({ col, asc: opts?.ascending !== false });
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }

  private match(r: Row): boolean {
    const base = this.filters.every((f) =>
      f.kind === "is" ? (f.val === null ? r[f.col] == null : r[f.col] === f.val) : r[f.col] === f.val
    );
    const ins = this.inFilters.every((f) => f.vals.includes(r[f.col]));
    return base && ins && (!this.orFilter || this.orFilter(r));
  }

  private run(): { data: Row[]; error: null } {
    if (this.op === "insert" || this.op === "upsert") {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const p of incoming) {
        const existing =
          this.op === "upsert" && this.conflictCols.length > 0
            ? this.rows.find((r) => this.conflictCols.every((c) => r[c] === p[c]))
            : undefined;
        if (existing) {
          if (!this.ignoreDuplicates) Object.assign(existing, p);
          out.push(existing);
        } else {
          const row: Row = {
            id: `row-${++idCounter}`,
            created_at: new Date(Date.UTC(2026, 6, 1, 0, 0, idCounter)).toISOString(),
            ...p,
          };
          this.rows.push(row);
          out.push(row);
        }
      }
      return { data: out, error: null };
    }
    if (this.op === "update") {
      const hit = this.rows.filter((r) => this.match(r));
      for (const r of hit) Object.assign(r, this.payload as Row);
      return { data: hit, error: null };
    }
    let hit = this.rows.filter((r) => this.match(r));
    for (const { col, asc } of [...this.orderBys].reverse()) {
      hit = [...hit].sort((a, b) => {
        const av = a[col] as string | number;
        const bv = b[col] as string | number;
        if (av === bv) return 0;
        return (av < bv ? -1 : 1) * (asc ? 1 : -1);
      });
    }
    if (this.limitN !== null) hit = hit.slice(0, this.limitN);
    return { data: hit, error: null };
  }

  single() {
    const { data } = this.run();
    return Promise.resolve({ data: data[0] ?? null, error: null });
  }
  maybeSingle() {
    const { data } = this.run();
    return Promise.resolve({ data: data[0] ?? null, error: null });
  }
  then(resolve: (v: { data: unknown; error: null }) => unknown) {
    const { data } = this.run();
    return Promise.resolve(resolve({ data, error: null }));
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

// Import AFTER the mock is registered (core/sections shares it).
import {
  emptyProfile,
  getProfile,
  upsertProfile,
  addCheckin,
  listCheckins,
  lastCheckinAt,
  latestCheckins,
  PROFILE_FIELD_MAX,
  PREFERRED_NAME_MAX,
  CHECKIN_MESSAGE_MAX,
} from "./profile";

function section(id: string, instructorId: string | null, isReal = true): Row {
  return {
    id,
    label: id,
    is_real: isReal,
    instructor_id: instructorId,
    meeting_days: null,
    meeting_time: null,
    enrollment_open: true,
    instructors: instructorId ? { name: instructorId, github_org: null } : null,
  };
}

/** Seed one check-in row WITH its students() join (the fake returns rows as-is). */
function seedCheckin(
  studentId: string,
  status: string,
  createdAt: string,
  student: {
    name: string;
    email: string | null;
    section_id: string | null;
    preview_owner?: string | null;
  },
  message: string | null = null
): void {
  tables.student_checkins.push({
    id: `ci-${++idCounter}`,
    student_id: studentId,
    status,
    message,
    created_at: createdAt,
    students: student,
  });
}

beforeEach(() => {
  idCounter = 0;
  tables = {
    student_profiles: [],
    student_checkins: [],
    sections: [
      section("mon_wed", "ps"),
      section("tue_thu", "ps"),
      section("ya_a", "ya"),
      section("debug", null, false),
    ],
  };
});

describe("getProfile / upsertProfile", () => {
  it("returns the empty default when the student never saved a profile", async () => {
    const p = await getProfile("stu-1");
    expect(p).toEqual(emptyProfile());
    expect(p.updated_at).toBeNull();
  });

  it("first save creates the row; later PATCHes merge (untouched fields survive)", async () => {
    const first = await upsertProfile("stu-1", {
      preferred_name: "  PJ ",
      background: "Econ major",
    });
    expect(first.preferred_name).toBe("PJ"); // trimmed
    expect(first.background).toBe("Econ major");
    expect(first.updated_at).not.toBeNull();

    const second = await upsertProfile("stu-1", { goals: "Ship an app" });
    expect(second.background).toBe("Econ major"); // preserved
    expect(second.goals).toBe("Ship an app");

    const read = await getProfile("stu-1");
    expect(read.preferred_name).toBe("PJ");
    expect(read.goals).toBe("Ship an app");
    expect(tables.student_profiles).toHaveLength(1); // one row per student
  });

  it("rejects a non-string field with a 400 HttpError", async () => {
    await expect(
      upsertProfile("stu-1", { background: 42 as unknown as string })
    ).rejects.toMatchObject({ status: 400, code: "bad_profile" });
  });

  it("rejects over-cap fields (never silently truncates)", async () => {
    await expect(
      upsertProfile("stu-1", { interests: "x".repeat(PROFILE_FIELD_MAX + 1) })
    ).rejects.toMatchObject({ status: 400, code: "too_long" });
    await expect(
      upsertProfile("stu-1", { preferred_name: "x".repeat(PREFERRED_NAME_MAX + 1) })
    ).rejects.toMatchObject({ status: 400, code: "too_long" });
    expect(tables.student_profiles).toHaveLength(0); // nothing written
  });
});

describe("addCheckin (validation, plan §5b)", () => {
  it("stores a valid status with a trimmed message", async () => {
    const c = await addCheckin("stu-1", "struggling", "  pandas is rough  ");
    expect(c.status).toBe("struggling");
    expect(c.message).toBe("pandas is rough");
    expect(c.created_at).toBeTruthy();
    expect(tables.student_checkins).toHaveLength(1);
  });

  it("message is optional; an empty/whitespace note is stored as null", async () => {
    const c = await addCheckin("stu-1", "going_well", "   ");
    expect(c.message).toBeUndefined();
    expect(tables.student_checkins[0].message).toBeNull();
  });

  it("rejects an unknown status (enum is closed)", async () => {
    for (const bad of ["great", "", 3, null, undefined]) {
      await expect(addCheckin("stu-1", bad)).rejects.toMatchObject(
        new HttpError(400, "bad_status")
      );
    }
    expect(tables.student_checkins).toHaveLength(0);
  });

  it("rejects a message over 2000 chars", async () => {
    await expect(
      addCheckin("stu-1", "getting_by", "x".repeat(CHECKIN_MESSAGE_MAX + 1))
    ).rejects.toMatchObject({ status: 400, code: "message_too_long" });
    expect(tables.student_checkins).toHaveLength(0);
  });
});

describe("listCheckins / lastCheckinAt", () => {
  const stu = { name: "A", email: "a@usc.edu", section_id: "mon_wed" };

  it("returns newest first, capped at the limit", async () => {
    seedCheckin("stu-1", "going_well", "2026-06-01T00:00:00Z", stu);
    seedCheckin("stu-1", "getting_by", "2026-06-10T00:00:00Z", stu);
    seedCheckin("stu-1", "struggling", "2026-06-20T00:00:00Z", stu);
    seedCheckin("stu-2", "going_well", "2026-06-25T00:00:00Z", stu); // other student

    const all = await listCheckins("stu-1");
    expect(all.map((c) => c.status)).toEqual(["struggling", "getting_by", "going_well"]);

    const one = await listCheckins("stu-1", 1);
    expect(one).toHaveLength(1);
    expect(one[0].status).toBe("struggling");

    expect(await lastCheckinAt("stu-1")).toBe("2026-06-20T00:00:00Z"); // as seeded
  });

  it("lastCheckinAt is null when the student never checked in", async () => {
    expect(await lastCheckinAt("stu-none")).toBeNull();
  });
});

describe("latestCheckins (admin feed, plan §6)", () => {
  const ps1 = { name: "Pat", email: "pat@usc.edu", section_id: "mon_wed" };
  const ya1 = { name: "Yas", email: "yas@usc.edu", section_id: "ya_a" };
  const dbg = { name: "Debug Dana", email: null, section_id: "debug" };
  const off = { name: "Off Roster", email: "off@usc.edu", section_id: null };

  beforeEach(() => {
    seedCheckin("stu-ps", "struggling", "2026-06-01T00:00:00Z", ps1, "old + rough");
    seedCheckin("stu-ps", "going_well", "2026-06-20T00:00:00Z", ps1, "better now");
    seedCheckin("stu-ya", "getting_by", "2026-06-15T00:00:00Z", ya1);
    seedCheckin("stu-dbg", "going_well", "2026-06-10T00:00:00Z", dbg);
    seedCheckin("stu-off", "struggling", "2026-06-05T00:00:00Z", off);
  });

  it("keeps only the LATEST check-in per student, newest first", async () => {
    const feed = await latestCheckins("all");
    const ps = feed.find((r) => r.student_id === "stu-ps")!;
    expect(ps.status).toBe("going_well"); // the June-20 row wins
    expect(ps.message).toBe("better now");
    expect(feed.filter((r) => r.student_id === "stu-ps")).toHaveLength(1);
    expect(feed.map((r) => r.student_id)).toEqual([
      "stu-ps",
      "stu-ya",
      "stu-dbg",
      "stu-off",
    ]);
  });

  it("super-admin sees every student", async () => {
    const feed = await latestCheckins("all");
    expect(feed).toHaveLength(4);
  });

  it("a scoped instructor sees own sections + shared/debug + sectionless only", async () => {
    const feed = await latestCheckins("ya");
    const ids = feed.map((r) => r.student_id);
    expect(ids).toContain("stu-ya"); // own section
    expect(ids).toContain("stu-dbg"); // shared debug section is in scope
    expect(ids).toContain("stu-off"); // no section → shared bucket treatment
    expect(ids).not.toContain("stu-ps"); // another instructor's student
  });

  it("carries who/status/message/when for the feed UI", async () => {
    const feed = await latestCheckins("ps");
    const ps = feed.find((r) => r.student_id === "stu-ps")!;
    expect(ps).toMatchObject({
      name: "Pat",
      email: "pat@usc.edu",
      section_id: "mon_wed",
      status: "going_well",
      created_at: "2026-06-20T00:00:00Z",
    });
  });

  it("PREVIEW students' check-ins never reach the feed (any scope)", async () => {
    // The preview student checks in like a real student (the flow must be
    // debuggable end-to-end) — but the instructor feed drops the row.
    seedCheckin("stu-prev", "struggling", "2026-06-30T00:00:00Z", {
      name: "Peng (preview)",
      email: null,
      section_id: "mon_wed",
      preview_owner: "ps",
    });
    for (const scope of ["all", "ps", "ya"]) {
      const ids = (await latestCheckins(scope)).map((r) => r.student_id);
      expect(ids).not.toContain("stu-prev");
    }
    // Real students are unaffected.
    expect((await latestCheckins("all")).map((r) => r.student_id)).toContain("stu-ps");
  });
});
