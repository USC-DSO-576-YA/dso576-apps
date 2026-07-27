import { describe, it, expect, vi, beforeEach } from "vitest";
import { HttpError } from "../http";

// lib/me/checkins tests (plan §2.5/§4.3) over an in-memory fake of the Supabase
// builder chain — the REAL core/sections runs underneath against the same fake
// DB. Covers: addCheckin validation + insert, listCheckins id-desc ordering /
// limit (bigserial, NOT a timestamp), lastCheckinOn, and the latestCheckins
// admin feed (latest per account + scope filtering + preview exclusion). Dates
// only — created_on is a Pacific "YYYY-MM-DD".

interface Row {
  [k: string]: unknown;
}

let tables: Record<string, Row[]> = {};
let idCounter = 0;

type Filter = { kind: "eq" | "is"; col: string; val: unknown };

class FakeBuilder {
  private op: "select" | "insert" = "select";
  private payload: Row = {};
  private filters: Filter[] = [];
  private orFilter: ((r: Row) => boolean) | null = null;
  private orderBys: { col: string; asc: boolean }[] = [];
  private limitN: number | null = null;

  constructor(private rows: Row[]) {}

  select() {
    return this;
  }
  insert(p: Row) {
    this.op = "insert";
    this.payload = p;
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
  in() {
    return this;
  }
  or(expr: string) {
    const clauses = expr.split(",").map((c) => c.split("."));
    this.orFilter = (r) =>
      clauses.some(([col, op, val]) => (op === "eq" ? String(r[col]) === val : r[col] == null));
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
    return base && (!this.orFilter || this.orFilter(r));
  }

  private run(): { data: Row[]; error: null } {
    if (this.op === "insert") {
      const row: Row = {
        id: ++idCounter, // bigserial — numeric, so id-desc ordering is real
        created_on: "2026-07-01",
        ...this.payload,
      };
      this.rows.push(row);
      return { data: [row], error: null };
    }
    let hit = this.rows.filter((r) => this.match(r));
    for (const { col, asc } of [...this.orderBys].reverse()) {
      hit = [...hit].sort((a, b) => {
        const av = a[col] as number | string;
        const bv = b[col] as number | string;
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

import {
  addCheckin,
  listCheckins,
  lastCheckinOn,
  latestCheckins,
  CHECKIN_MESSAGE_MAX,
} from "./checkins";

function section(id: string, instructorId: string | null, isReal = true): Row {
  return {
    id,
    label: id,
    is_real: isReal,
    instructor_id: instructorId,
    instructors: instructorId ? { name: instructorId, github_org: null } : null,
  };
}

/** Seed one check-in row WITH its accounts() join (the fake returns rows as-is). */
function seedCheckin(
  accountId: string,
  status: string,
  createdOn: string,
  account: {
    name: string;
    email: string | null;
    section_id: string | null;
    preview_owner?: string | null;
  },
  message: string | null = null
): void {
  tables.account_checkins.push({
    id: ++idCounter,
    account_id: accountId,
    status,
    message,
    created_on: createdOn,
    accounts: account,
  });
}

beforeEach(() => {
  idCounter = 0;
  tables = {
    account_checkins: [],
    sections: [
      section("mon_wed", "ps"),
      section("ya_a", "ya"),
      section("debug", null, false),
    ],
  };
});

describe("addCheckin (validation, plan §4.3)", () => {
  it("stores a valid status with a trimmed message and a created_on date", async () => {
    const c = await addCheckin("stu-1", "struggling", "  pandas is rough  ");
    expect(c.status).toBe("struggling");
    expect(c.message).toBe("pandas is rough");
    expect(c.created_on).toBe("2026-07-01");
    expect(tables.account_checkins).toHaveLength(1);
  });

  it("message is optional; an empty/whitespace note is stored as null", async () => {
    const c = await addCheckin("stu-1", "going_well", "   ");
    expect(c.message).toBeUndefined();
    expect(tables.account_checkins[0].message).toBeNull();
  });

  it("rejects an unknown status (enum is closed)", async () => {
    for (const bad of ["great", "", 3, null, undefined]) {
      await expect(addCheckin("stu-1", bad)).rejects.toMatchObject(
        new HttpError(400, "bad_status")
      );
    }
    expect(tables.account_checkins).toHaveLength(0);
  });

  it("rejects a message over the cap", async () => {
    await expect(
      addCheckin("stu-1", "getting_by", "x".repeat(CHECKIN_MESSAGE_MAX + 1))
    ).rejects.toMatchObject({ status: 400, code: "message_too_long" });
    expect(tables.account_checkins).toHaveLength(0);
  });
});

describe("listCheckins / lastCheckinOn (id-desc ordering)", () => {
  const stu = { name: "A", email: null, section_id: "mon_wed" };

  it("returns newest first BY ID (not by date), capped at the limit", async () => {
    // Same date on every row — ordering must come from the bigserial id, so a
    // date-only schema still shows the true chronological order.
    seedCheckin("stu-1", "going_well", "2026-07-01", stu);
    seedCheckin("stu-1", "getting_by", "2026-07-01", stu);
    seedCheckin("stu-1", "struggling", "2026-07-01", stu);
    seedCheckin("stu-2", "going_well", "2026-07-01", stu); // other student

    const all = await listCheckins("stu-1");
    expect(all.map((c) => c.status)).toEqual(["struggling", "getting_by", "going_well"]);

    const one = await listCheckins("stu-1", 1);
    expect(one).toHaveLength(1);
    expect(one[0].status).toBe("struggling");

    expect(await lastCheckinOn("stu-1")).toBe("2026-07-01");
  });

  it("lastCheckinOn is null when the student never checked in", async () => {
    expect(await lastCheckinOn("stu-none")).toBeNull();
  });
});

describe("latestCheckins (admin feed)", () => {
  const ps1 = { name: "Pat", email: "pat@usc.edu", section_id: "mon_wed" };
  const ya1 = { name: "Yas", email: "yas@usc.edu", section_id: "ya_a" };
  const dbg = { name: "Debug Dana", email: null, section_id: "debug" };
  const off = { name: "Off Roster", email: null, section_id: null };

  beforeEach(() => {
    seedCheckin("stu-ps", "struggling", "2026-06-01", ps1, "old + rough");
    seedCheckin("stu-ya", "getting_by", "2026-06-15", ya1);
    seedCheckin("stu-dbg", "going_well", "2026-06-10", dbg);
    seedCheckin("stu-off", "struggling", "2026-06-05", off);
    seedCheckin("stu-ps", "going_well", "2026-06-20", ps1, "better now"); // newest id
  });

  it("keeps only the LATEST check-in per account (highest id wins)", async () => {
    const feed = await latestCheckins("all");
    const ps = feed.find((r) => r.account_id === "stu-ps")!;
    expect(ps.status).toBe("going_well");
    expect(ps.message).toBe("better now");
    expect(ps.created_at).toBe("2026-06-20"); // created_on surfaced under the feed key
    expect(feed.filter((r) => r.account_id === "stu-ps")).toHaveLength(1);
  });

  it("super-admin sees every account; a scoped instructor sees own + shared/sectionless", async () => {
    expect(await latestCheckins("all")).toHaveLength(4);
    const ya = (await latestCheckins("ya")).map((r) => r.account_id);
    expect(ya).toContain("stu-ya");
    expect(ya).toContain("stu-dbg"); // shared debug section in scope
    expect(ya).toContain("stu-off"); // sectionless → shared bucket
    expect(ya).not.toContain("stu-ps"); // another instructor's student
  });

  it("PREVIEW accounts' check-ins never reach the feed (any scope)", async () => {
    seedCheckin("stu-prev", "struggling", "2026-06-30", {
      name: "Peng (preview)",
      email: null,
      section_id: "mon_wed",
      preview_owner: "ps",
    });
    for (const scope of ["all", "ps", "ya"]) {
      const ids = (await latestCheckins(scope)).map((r) => r.account_id);
      expect(ids).not.toContain("stu-prev");
    }
  });
});
