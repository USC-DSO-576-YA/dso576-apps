import { describe, it, expect, vi, beforeEach } from "vitest";
import { HttpError } from "../http";

// hw/homework tests (plan §2.3/§4.4) over an in-memory fake of the Supabase
// builder chain — the REAL core/sections runs underneath against the same fake
// DB. The per-student GitHub provisioning subsystem is GONE (de-identification):
// each week has ONE shared course repo (clone_repo). Covers: repoLinks helper,
// ensureDefaultWeeks idempotency + defaults, getHomeworkForAccount edge states
// + the clone-repo links, and upsert/copy scope enforcement.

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
  private orFilter: ((r: Row) => boolean) | null = null;
  private orderBys: { col: string; asc: boolean }[] = [];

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
  limit() {
    return this;
  }

  private match(r: Row): boolean {
    const base = this.filters.every((f) =>
      f.kind === "is" ? (f.val === null ? r[f.col] == null : r[f.col] === f.val) : r[f.col] === f.val
    );
    return base && (!this.orFilter || this.orFilter(r));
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
          const row: Row = { id: `row-${++idCounter}`, ...p };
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
  WEEK_COUNT,
  WEEK_SLUGS,
  weekSlug,
  repoLinks,
  normalizeGradescopeUrl,
  ensureDefaultWeeks,
  listWeeks,
  getHomeworkForAccount,
  upsertHomeworkWeek,
  copyHomeworkWeek,
} from "./homework";
import type { AccountIdentity } from "../core/identity";

function identity(over: Partial<AccountIdentity> = {}): AccountIdentity {
  return {
    access_code_id: "ac-1",
    account_id: "stu-1",
    handle: "S-K4M7X2",
    section_id: "mon_wed",
    active_module_id: "mod-3",
    instructor_note: null,
    is_preview: false,
    ...over,
  };
}

function section(id: string, instructorId: string | null, isReal = true): Row {
  return {
    id,
    label: id,
    is_real: isReal,
    instructor_id: instructorId,
    instructors: instructorId ? { name: instructorId, github_org: null } : null,
  };
}

beforeEach(() => {
  idCounter = 0;
  tables = {
    hw_weeks: [],
    modules: [
      { id: "mod-1", quiz_number: 1 },
      { id: "mod-3", quiz_number: 3 },
    ],
    sections: [
      section("mon_wed", "ps"),
      section("ya_a", "ya"),
      section("ya_b", "ya"),
      section("debug", null, false),
    ],
  };
});

describe("WEEK_SLUGS (canonical module slugs)", () => {
  it("is 1-indexed, covers weeks 1..13, and each slug is NN-name matching its number", () => {
    for (let n = 1; n <= WEEK_COUNT; n++) {
      const slug = weekSlug(n);
      expect(slug).toBeTruthy();
      expect(slug).toBe(WEEK_SLUGS[n]);
      expect(slug!.startsWith(String(n).padStart(2, "0") + "-")).toBe(true);
    }
    // Week 1 + a mid-term slug are the finalized names (course_contents/modules).
    expect(weekSlug(1)).toBe("01-onboard");
    expect(weekSlug(3)).toBe("03-frame");
    // Week 14 (14-rehearse) is listed for completeness; nothing beyond it.
    expect(weekSlug(14)).toBe("14-rehearse");
    expect(weekSlug(15)).toBeNull();
  });
});

describe("repoLinks (clone-URL helper)", () => {
  it("derives github/clone/zip URLs from an owner/repo string", () => {
    expect(repoLinks("USC-DSO-576-PS/03-frame")).toEqual({
      github_url: "https://github.com/USC-DSO-576-PS/03-frame",
      clone_url: "https://github.com/USC-DSO-576-PS/03-frame.git",
      zip_url: "https://github.com/USC-DSO-576-PS/03-frame/archive/refs/heads/main.zip",
    });
  });

  it("tolerates a full URL / trailing .git and rejects blanks/malformed", () => {
    expect(repoLinks("https://github.com/O/R.git")!.github_url).toBe("https://github.com/O/R");
    expect(repoLinks(null)).toBeNull();
    expect(repoLinks("")).toBeNull();
    expect(repoLinks("no-slash")).toBeNull();
  });
});

describe("normalizeGradescopeUrl", () => {
  it("turns a copied instructor URL into the student assignment root", () => {
    expect(
      normalizeGradescopeUrl(
        " https://www.gradescope.com/courses/1364142/assignments/8455924/outline/edit "
      )
    ).toBe("https://www.gradescope.com/courses/1364142/assignments/8455924");
  });

  it("fails closed for non-HTTPS, lookalike hosts, and non-assignment paths", () => {
    expect(normalizeGradescopeUrl("javascript:alert(1)")).toBeNull();
    expect(
      normalizeGradescopeUrl("http://www.gradescope.com/courses/1/assignments/2")
    ).toBeNull();
    expect(
      normalizeGradescopeUrl("https://gradescope.example/courses/1/assignments/2")
    ).toBeNull();
    expect(normalizeGradescopeUrl("https://www.gradescope.com/courses/1")).toBeNull();
  });
});

describe("ensureDefaultWeeks (idempotent init)", () => {
  it("creates rows for quizzes 1–13 with clone_repo null + default copy", async () => {
    await ensureDefaultWeeks("mon_wed");
    const rows = tables.hw_weeks.filter((r) => r.section_id === "mon_wed");
    expect(rows).toHaveLength(WEEK_COUNT);

    const week1 = rows.find((r) => r.quiz_number === 1)!;
    expect(week1.clone_repo).toBeNull();
    expect(week1.gradescope_url).toBeNull();
    expect(week1.due_items).toEqual(["Practice Quiz 1"]);

    const week2 = rows.find((r) => r.quiz_number === 2)!;
    expect(String(week2.instructions_md)).toContain("course repo");
  });

  it("is idempotent: a second call adds nothing and NEVER touches edits", async () => {
    await ensureDefaultWeeks("mon_wed");
    const week3 = tables.hw_weeks.find(
      (r) => r.section_id === "mon_wed" && r.quiz_number === 3
    )!;
    week3.instructions_md = "EDITED BY ADMIN";
    week3.clone_repo = "USC-DSO-576-PS/03-frame";
    week3.gradescope_url = "https://www.gradescope.com/courses/1/assignments/3";

    await ensureDefaultWeeks("mon_wed");
    expect(tables.hw_weeks.filter((r) => r.section_id === "mon_wed")).toHaveLength(WEEK_COUNT);
    expect(week3.instructions_md).toBe("EDITED BY ADMIN");
    expect(week3.clone_repo).toBe("USC-DSO-576-PS/03-frame");
    expect(week3.gradescope_url).toBe(
      "https://www.gradescope.com/courses/1/assignments/3"
    );
  });

  it("fills only the MISSING weeks for a partially-initialized section", async () => {
    tables.hw_weeks.push({
      section_id: "mon_wed",
      quiz_number: 5,
      clone_repo: "USC-DSO-576-PS/05-custom",
      gradescope_url: null,
      instructions_md: "keep me",
      due_items: [],
    });
    await ensureDefaultWeeks("mon_wed");
    const rows = tables.hw_weeks.filter((r) => r.section_id === "mon_wed");
    expect(rows).toHaveLength(WEEK_COUNT);
    expect(rows.find((r) => r.quiz_number === 5)!.clone_repo).toBe("USC-DSO-576-PS/05-custom");
  });

  it("listWeeks returns the 13-week grid in order (admin tab feed)", async () => {
    const weeks = await listWeeks("mon_wed");
    expect(weeks.map((w) => w.quiz_number)).toEqual(
      Array.from({ length: WEEK_COUNT }, (_, i) => i + 1)
    );
  });
});

describe("getHomeworkForAccount (§4.4 edge states + clone-repo links)", () => {
  it("resolves the ACTIVE week from modules.quiz_number with its clone-repo links", async () => {
    await upsertHomeworkWeek("all", "mon_wed", 3, {
      clone_repo: "USC-DSO-576-PS/03-frame",
      gradescope_url:
        "https://www.gradescope.com/courses/1364142/assignments/8455924/outline/edit",
    });
    const hw = await getHomeworkForAccount(identity());
    expect(hw).not.toBeNull();
    expect(hw!.quiz_number).toBe(3);
    expect(hw!.section_id).toBe("mon_wed");
    expect(hw!.clone_repo).toBe("USC-DSO-576-PS/03-frame");
    expect(hw!.links!.clone_url).toBe("https://github.com/USC-DSO-576-PS/03-frame.git");
    expect(hw!.links!.zip_url).toContain("/archive/refs/heads/main.zip");
    expect(hw!.gradescope_url).toBe(
      "https://www.gradescope.com/courses/1364142/assignments/8455924"
    );
    expect(hw!.due_items).toEqual(["Practice Quiz 3"]);
  });

  it("auto-initializes the section's weeks on first read; links null until clone_repo set", async () => {
    expect(tables.hw_weeks).toHaveLength(0);
    const hw = await getHomeworkForAccount(identity());
    expect(tables.hw_weeks.filter((r) => r.section_id === "mon_wed")).toHaveLength(WEEK_COUNT);
    expect(hw!.clone_repo).toBeNull();
    expect(hw!.links).toBeNull();
  });

  it("no active module → null (the 'No homework posted yet' state)", async () => {
    expect(await getHomeworkForAccount(identity({ active_module_id: null }))).toBeNull();
  });

  it("no section → null", async () => {
    expect(await getHomeworkForAccount(identity({ section_id: null }))).toBeNull();
  });

  it("unknown module id → null", async () => {
    expect(await getHomeworkForAccount(identity({ active_module_id: "mod-gone" }))).toBeNull();
  });
});

describe("upsertHomeworkWeek (admin edit, scope FIRST)", () => {
  it("rejects an out-of-scope section with 403 before writing", async () => {
    await expect(
      upsertHomeworkWeek("ya", "mon_wed", 2, { clone_repo: "x/y" })
    ).rejects.toThrow(HttpError);
    expect(tables.hw_weeks).toHaveLength(0); // scope check came FIRST
  });

  it("rejects a bad quiz number", async () => {
    await expect(upsertHomeworkWeek("all", "mon_wed", 14, {})).rejects.toMatchObject({
      status: 400,
    });
    await expect(upsertHomeworkWeek("all", "mon_wed", 0, {})).rejects.toMatchObject({
      status: 400,
    });
  });

  it("applies the patch (normalizes Gradescope, trims dues, blanks clone repo)", async () => {
    await upsertHomeworkWeek("ps", "mon_wed", 2, {
      clone_repo: "  ",
      gradescope_url:
        " https://www.gradescope.com/courses/1364142/assignments/8455924/outline/edit ",
      instructions_md: "Do the loops.",
      due_items: [" Practice Quiz 2 ", "", "Project: Vision"],
    });
    const row = tables.hw_weeks.find(
      (r) => r.section_id === "mon_wed" && r.quiz_number === 2
    )!;
    expect(row.clone_repo).toBeNull();
    expect(row.gradescope_url).toBe(
      "https://www.gradescope.com/courses/1364142/assignments/8455924"
    );
    expect(row.instructions_md).toBe("Do the loops.");
    expect(row.due_items).toEqual(["Practice Quiz 2", "Project: Vision"]);
  });

  it("clears a blank Gradescope URL and rejects unsafe or foreign URLs", async () => {
    await upsertHomeworkWeek("ps", "mon_wed", 2, { gradescope_url: "  " });
    const row = tables.hw_weeks.find(
      (r) => r.section_id === "mon_wed" && r.quiz_number === 2
    )!;
    expect(row.gradescope_url).toBeNull();

    for (const bad of [
      "javascript:alert(1)",
      "http://www.gradescope.com/courses/1/assignments/2",
      "https://gradescope.example/courses/1/assignments/2",
      42,
    ]) {
      await expect(
        upsertHomeworkWeek("ps", "mon_wed", 2, {
          gradescope_url: bad as unknown as string,
        })
      ).rejects.toMatchObject({ status: 400, message: "bad_gradescope_url" });
    }
  });

  it("the super-admin scope 'all' can edit anyone's section", async () => {
    await upsertHomeworkWeek("all", "ya_a", 4, { instructions_md: "hi" });
    const row = tables.hw_weeks.find((r) => r.section_id === "ya_a" && r.quiz_number === 4)!;
    expect(row.instructions_md).toBe("hi");
  });
});

describe("copyHomeworkWeek (copy-to-my-other-sections)", () => {
  it("copies one week's config to each target", async () => {
    await upsertHomeworkWeek("ya", "ya_a", 3, {
      clone_repo: "USC-DSO-576-YA/03-frame",
      gradescope_url: "https://www.gradescope.com/courses/1364142/assignments/8455924",
      instructions_md: "Recurse.",
      due_items: ["Practice Quiz 3", "Reading"],
    });
    await copyHomeworkWeek("ya", "ya_a", ["ya_b"], 3);
    const target = tables.hw_weeks.find(
      (r) => r.section_id === "ya_b" && r.quiz_number === 3
    )!;
    expect(target.clone_repo).toBe("USC-DSO-576-YA/03-frame");
    expect(target.gradescope_url).toBe(
      "https://www.gradescope.com/courses/1364142/assignments/8455924"
    );
    expect(target.instructions_md).toBe("Recurse.");
    expect(target.due_items).toEqual(["Practice Quiz 3", "Reading"]);
  });

  it("copies a null Gradescope link over a stale target link", async () => {
    await upsertHomeworkWeek("ya", "ya_a", 3, { gradescope_url: null });
    await upsertHomeworkWeek("ya", "ya_b", 3, {
      gradescope_url: "https://www.gradescope.com/courses/9/assignments/9",
    });
    await copyHomeworkWeek("ya", "ya_a", ["ya_b"], 3);
    const target = tables.hw_weeks.find(
      (r) => r.section_id === "ya_b" && r.quiz_number === 3
    )!;
    expect(target.gradescope_url).toBeNull();
  });

  it("enforces scope on the TARGETS too (ya cannot copy INTO a ps section)", async () => {
    await expect(copyHomeworkWeek("ya", "ya_a", ["mon_wed"], 3)).rejects.toMatchObject({
      status: 403,
    });
  });

  it("enforces scope on the source", async () => {
    await expect(copyHomeworkWeek("ya", "mon_wed", ["ya_a"], 3)).rejects.toMatchObject({
      status: 403,
    });
  });
});
