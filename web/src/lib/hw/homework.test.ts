import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HttpError } from "../http";

// hw/homework tests (plan §4 + §5d + §6a) over an in-memory fake of the
// Supabase builder chain — the REAL core/github runs underneath against the
// same fake DB and a scripted global fetch; the real GitHub API and DB are
// never touched. Covers: ensureDefaultWeeks idempotency + defaults,
// getHomeworkForAccount (edge states + the cw_repos repo_url join),
// upsert/copy scope enforcement, and provisionSectionWeek statuses
// (invited/skipped/error + the debug-section clean skip).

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

// Import AFTER the mock is registered (core/github + core/sections share it).
import {
  WEEK_COUNT,
  defaultRepoPrefix,
  ensureDefaultWeeks,
  listWeeks,
  getHomeworkForAccount,
  upsertHomeworkWeek,
  copyHomeworkWeek,
  provisionSectionWeek,
} from "./homework";
import type { AccountIdentity } from "../core/identity";

const fetchMock = vi.fn();

function res(status: number, body: unknown = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

function scriptHappyGithub() {
  fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    if (method === "GET" && /\/repos\/[^/]+\/[^/]+$/.test(url)) return res(404);
    if (method === "POST" && url.includes("/generate")) return res(201);
    if (method === "PUT" && url.includes("/collaborators/")) return res(201);
    if (method === "PUT" && url.includes("/memberships/")) return res(200, { state: "pending" });
    throw new Error(`unexpected fetch ${method} ${url}`);
  });
}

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

beforeEach(() => {
  idCounter = 0;
  tables = {
    hw_weeks: [],
    cw_repos: [],
    modules: [
      { id: "mod-1", quiz_number: 1 },
      { id: "mod-3", quiz_number: 3 },
    ],
    sections: [
      {
        id: "mon_wed",
        label: "Mon/Wed 12:30",
        is_real: true,
        instructor_id: "ps",
        meeting_days: "mon_wed",
        meeting_time: "12:30",
        enrollment_open: true,
        instructors: { name: "Peng Shi", github_org: "USC-DSO-576-PS" },
      },
      {
        id: "ya_a",
        label: "Yeganeh A",
        is_real: true,
        instructor_id: "ya",
        meeting_days: "mon_wed",
        meeting_time: "11:00",
        enrollment_open: true,
        instructors: { name: "Yeganeh Alimohammadi", github_org: "USC-DSO-576-YA" },
      },
      {
        id: "ya_b",
        label: "Yeganeh B",
        is_real: true,
        instructor_id: "ya",
        meeting_days: "mon_wed",
        meeting_time: "12:30",
        enrollment_open: true,
        instructors: { name: "Yeganeh Alimohammadi", github_org: "USC-DSO-576-YA" },
      },
      {
        id: "debug",
        label: "Debug",
        is_real: false,
        instructor_id: null,
        meeting_days: null,
        meeting_time: null,
        enrollment_open: true,
        instructors: null,
      },
    ],
    accounts: [],
  };
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GITHUB_PROVISION_TOKEN", "test-token");
  vi.stubEnv("GITHUB_TEMPLATE_REPO", "USC-DSO-576-PS/01-onboard-template");
  vi.stubEnv("GITHUB_REPO_OWNER", "USC-DSO-576-PS");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("ensureDefaultWeeks (idempotent init, plan §4 [R])", () => {
  it("creates rows for quizzes 1–13 with the documented defaults", async () => {
    await ensureDefaultWeeks("mon_wed");
    const rows = tables.hw_weeks.filter((r) => r.section_id === "mon_wed");
    expect(rows).toHaveLength(WEEK_COUNT);

    const week1 = rows.find((r) => r.quiz_number === 1)!;
    expect(week1.repo_prefix).toBe("01-onboard");
    expect(week1.due_items).toEqual(["Practice Quiz 1"]);
    expect(week1.template_repo).toBeNull();

    const week2 = rows.find((r) => r.quiz_number === 2)!;
    expect(week2.repo_prefix).toBe("02-trace");
    expect(week2.due_items).toEqual(["Practice Quiz 2"]);
    expect(String(week2.instructions_md)).toContain("Clone your repo");

    const week13 = rows.find((r) => r.quiz_number === 13)!;
    expect(week13.repo_prefix).toBe("13-iterate");
  });

  it("uses the module slug for every default prefix (helper contract)", () => {
    expect(defaultRepoPrefix(1)).toBe("01-onboard");
    expect(defaultRepoPrefix(2)).toBe("02-trace");
    expect(defaultRepoPrefix(9)).toBe("09-audit");
    expect(defaultRepoPrefix(10)).toBe("10-test");
  });

  it("is idempotent: a second call adds nothing and NEVER touches edits", async () => {
    await ensureDefaultWeeks("mon_wed");
    const week3 = tables.hw_weeks.find(
      (r) => r.section_id === "mon_wed" && r.quiz_number === 3
    )!;
    week3.instructions_md = "EDITED BY ADMIN";
    week3.template_repo = "USC-DSO-576-PS/03-template";

    await ensureDefaultWeeks("mon_wed");
    expect(tables.hw_weeks.filter((r) => r.section_id === "mon_wed")).toHaveLength(WEEK_COUNT);
    expect(week3.instructions_md).toBe("EDITED BY ADMIN");
    expect(week3.template_repo).toBe("USC-DSO-576-PS/03-template");
  });

  it("fills only the MISSING weeks for a partially-initialized section", async () => {
    tables.hw_weeks.push({
      section_id: "mon_wed",
      quiz_number: 5,
      repo_prefix: "custom-05",
      template_repo: null,
      instructions_md: "keep me",
      due_items: [],
    });
    await ensureDefaultWeeks("mon_wed");
    const rows = tables.hw_weeks.filter((r) => r.section_id === "mon_wed");
    expect(rows).toHaveLength(WEEK_COUNT);
    expect(rows.find((r) => r.quiz_number === 5)!.repo_prefix).toBe("custom-05");
  });
});

describe("getHomeworkForAccount (§5d edge states + repo_url join)", () => {
  it("resolves the ACTIVE week from modules.quiz_number (repo name is a placeholder post-de-identification)", async () => {
    const hw = await getHomeworkForAccount(identity());
    expect(hw).not.toBeNull();
    expect(hw!.quiz_number).toBe(3);
    expect(hw!.section_id).toBe("mon_wed");
    expect(hw!.repo_prefix).toBe("03-frame");
    // The app no longer stores email, so no per-student USC id is derived — the
    // repo name is a placeholder until the shared-clone-repo rework (plan §2.3).
    expect(hw!.repo_name).toBe("03-frame-<your-usc-id>");
    expect(hw!.repo_url).toBeNull(); // not yet provisioned
    expect(hw!.due_items).toEqual(["Practice Quiz 3"]);
  });

  it("auto-initializes the section's weeks on first student read", async () => {
    expect(tables.hw_weeks).toHaveLength(0);
    await getHomeworkForAccount(identity());
    expect(tables.hw_weeks.filter((r) => r.section_id === "mon_wed")).toHaveLength(WEEK_COUNT);
  });

  it("joins repo_url from the student's INVITED cw_repos row (kind = prefix)", async () => {
    tables.cw_repos.push({
      student_id: "stu-1",
      kind: "03-frame",
      repo_full_name: "USC-DSO-576-PS/03-frame-jtrojan",
      repo_url: "https://github.com/USC-DSO-576-PS/03-frame-jtrojan",
      github_username: "jane-trojan",
      org: "USC-DSO-576-PS",
      status: "invited",
      error: null,
    });
    const hw = await getHomeworkForAccount(identity());
    expect(hw!.repo_url).toBe("https://github.com/USC-DSO-576-PS/03-frame-jtrojan");
  });

  it("an error-status cw_repos row does NOT link (repo may not exist)", async () => {
    tables.cw_repos.push({
      student_id: "stu-1",
      kind: "03-frame",
      repo_full_name: "USC-DSO-576-PS/03-frame-jtrojan",
      repo_url: "https://github.com/USC-DSO-576-PS/03-frame-jtrojan",
      github_username: "jane-trojan",
      org: "USC-DSO-576-PS",
      status: "error",
      error: "boom",
    });
    const hw = await getHomeworkForAccount(identity());
    expect(hw!.repo_url).toBeNull();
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

  it("repo name is a placeholder for any account, not a crash", async () => {
    const hw = await getHomeworkForAccount(
      identity({ section_id: "debug", active_module_id: "mod-3" })
    );
    expect(hw).not.toBeNull();
    expect(hw!.repo_name).toBe("03-frame-<your-usc-id>");
    expect(hw!.repo_url).toBeNull();
  });
});

describe("upsertHomeworkWeek (admin edit, scope FIRST)", () => {
  it("rejects an out-of-scope section with 403 before writing", async () => {
    await expect(upsertHomeworkWeek("ya", "mon_wed", 2, { repo_prefix: "x" })).rejects.toThrow(
      HttpError
    );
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

  it("applies the patch (trims due items, blanks template to null)", async () => {
    await upsertHomeworkWeek("ps", "mon_wed", 2, {
      repo_prefix: " 02-loops ",
      template_repo: "  ",
      instructions_md: "Do the loops.",
      due_items: [" Practice Quiz 2 ", "", "Project: Vision"],
    });
    const row = tables.hw_weeks.find(
      (r) => r.section_id === "mon_wed" && r.quiz_number === 2
    )!;
    expect(row.repo_prefix).toBe("02-loops");
    expect(row.template_repo).toBeNull();
    expect(row.instructions_md).toBe("Do the loops.");
    expect(row.due_items).toEqual(["Practice Quiz 2", "Project: Vision"]);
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
      repo_prefix: "03-recursion",
      template_repo: "USC-DSO-576-YA/03-template",
      instructions_md: "Recurse.",
      due_items: ["Practice Quiz 3", "Reading"],
    });
    await copyHomeworkWeek("ya", "ya_a", ["ya_b"], 3);
    const target = tables.hw_weeks.find(
      (r) => r.section_id === "ya_b" && r.quiz_number === 3
    )!;
    expect(target.repo_prefix).toBe("03-recursion");
    expect(target.template_repo).toBe("USC-DSO-576-YA/03-template");
    expect(target.instructions_md).toBe("Recurse.");
    expect(target.due_items).toEqual(["Practice Quiz 3", "Reading"]);
    // Other weeks in the target are untouched defaults.
    const other = tables.hw_weeks.find(
      (r) => r.section_id === "ya_b" && r.quiz_number === 4
    )!;
    expect(other.repo_prefix).toBe("04-unpack");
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

describe("provisionSectionWeek (§6a button — per-student report)", () => {
  beforeEach(() => {
    tables.accounts = [
      {
        id: "stu-1",
        name: "Amy Done",
        email: "adone@usc.edu",
        section_id: "mon_wed",
        github_username: "amy-done",
      },
      {
        id: "stu-2",
        name: "Bob Fresh",
        email: "bfresh@usc.edu",
        section_id: "mon_wed",
        github_username: "bob-fresh",
      },
      {
        id: "stu-3",
        name: "Cal Nogithub",
        email: "cal@usc.edu",
        section_id: "mon_wed",
        github_username: null,
      },
    ];
    // Amy already has this week's repo → must be SKIPPED, GitHub untouched.
    tables.cw_repos.push({
      student_id: "stu-1",
      kind: "02-trace",
      repo_full_name: "USC-DSO-576-PS/02-trace-adone",
      repo_url: "https://github.com/USC-DSO-576-PS/02-trace-adone",
      github_username: "amy-done",
      org: "USC-DSO-576-PS",
      status: "invited",
      error: null,
    });
  });

  async function setTemplate(section: string, week: number) {
    await upsertHomeworkWeek("all", section, week, {
      template_repo: "USC-DSO-576-PS/02-template",
    });
  }

  it("scope is enforced FIRST (ya cannot provision a ps section; GitHub untouched)", async () => {
    await expect(provisionSectionWeek("ya", "mon_wed", 2)).rejects.toMatchObject({
      status: 403,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a non-onboarding week with NO template refuses cleanly (manual/CLI week)", async () => {
    await expect(provisionSectionWeek("ps", "mon_wed", 2)).rejects.toMatchObject({
      status: 400,
      code: "no_template",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("statuses: existing repo → skipped; fresh → invited; no GitHub → error", async () => {
    scriptHappyGithub();
    await setTemplate("mon_wed", 2);
    const result = await provisionSectionWeek("ps", "mon_wed", 2);

    expect(result.repo_prefix).toBe("02-trace");
    expect(result.template_repo).toBe("USC-DSO-576-PS/02-template");
    expect(result.total).toBe(3);
    expect(result.invited).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.errors).toBe(1);

    const byName = Object.fromEntries(result.results.map((r) => [r.name, r]));
    expect(byName["Amy Done"]).toMatchObject({ status: "skipped" });
    expect(byName["Bob Fresh"]).toMatchObject({
      status: "invited",
      repo_full_name: "USC-DSO-576-PS/02-trace-bfresh",
    });
    expect(byName["Cal Nogithub"]).toMatchObject({ status: "error", error: "no_github" });

    // Bob's row landed in cw_repos with kind = the week's prefix.
    const bobRow = tables.cw_repos.find((r) => r.student_id === "stu-2");
    expect(bobRow).toMatchObject({ kind: "02-trace", status: "invited" });
    // The week's template (not the onboarding default) was used.
    const generateCall = fetchMock.mock.calls.find(([u]) =>
      String(u).includes("/generate")
    );
    expect(String(generateCall![0])).toContain("/repos/USC-DSO-576-PS/02-template/generate");
  });

  it("PREVIEW students are excluded from the batch entirely (2026-07-07 preview mode)", async () => {
    scriptHappyGithub();
    tables.accounts.push({
      id: "stu-prev",
      name: "Peng (preview)",
      email: null,
      section_id: "mon_wed", // parked in the section being provisioned
      github_username: null,
      preview_owner: "ps",
    });
    await setTemplate("mon_wed", 2);
    const result = await provisionSectionWeek("ps", "mon_wed", 2);

    // Same 3 real students as the statuses test — the preview row doesn't
    // even appear in the report, let alone reach GitHub or cw_repos.
    expect(result.total).toBe(3);
    expect(result.results.map((r) => r.name)).not.toContain("Peng (preview)");
    expect(tables.cw_repos.find((r) => r.student_id === "stu-prev")).toBeUndefined();
  });

  it("debug section: skipped CLEANLY — no instructor → no org, GitHub untouched (§5d)", async () => {
    tables.accounts = [
      { id: "dbg-1", name: "Debug One", email: null, section_id: "debug", github_username: null },
      {
        id: "dbg-2",
        name: "Debug Two",
        email: "d2@usc.edu",
        section_id: "debug",
        github_username: "d2",
      },
    ];
    await setTemplate("debug", 2);
    const result = await provisionSectionWeek("all", "debug", 2);
    expect(result.total).toBe(2);
    expect(result.skipped).toBe(2);
    expect(result.invited).toBe(0);
    expect(result.errors).toBe(0);
    expect(result.note).toMatch(/no instructor/i);
    expect(result.results.every((r) => r.status === "skipped")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(tables.cw_repos.filter((r) => String(r.student_id).startsWith("dbg"))).toHaveLength(0);
  });

  it("week 1 (onboarding prefix) falls back to the GITHUB_TEMPLATE_REPO default", async () => {
    scriptHappyGithub();
    tables.accounts = [
      {
        id: "stu-2",
        name: "Bob Fresh",
        email: "bfresh@usc.edu",
        section_id: "mon_wed",
        github_username: "bob-fresh",
      },
    ];
    const result = await provisionSectionWeek("ps", "mon_wed", 1);
    expect(result.results[0]).toMatchObject({
      status: "invited",
      repo_full_name: "USC-DSO-576-PS/01-onboard-bfresh",
    });
    const generateCall = fetchMock.mock.calls.find(([u]) =>
      String(u).includes("/generate")
    );
    expect(String(generateCall![0])).toContain("01-onboard-template/generate");
  });

  it("chunking: limit caps GITHUB attempts; already-invited never eat the limit", async () => {
    scriptHappyGithub();
    tables.accounts.push({
      id: "stu-4",
      name: "Dee Fresh",
      email: "dfresh@usc.edu",
      section_id: "mon_wed",
      github_username: "dee-fresh",
    });
    await setTemplate("mon_wed", 2);

    // 4 students: Amy already invited (skipped, free), Bob + Dee fresh,
    // Cal no-github. limit 1 → exactly ONE provision attempt this call.
    const first = await provisionSectionWeek("ps", "mon_wed", 2, { limit: 1 });
    expect(first.done).toBe(false);
    expect(first.remaining).toBe(2); // Cal + Dee not attempted yet
    expect(first.total).toBe(2); // Amy (skipped) + Bob (invited)
    expect(first.invited).toBe(1);
    expect(first.skipped).toBe(1);
    const generates = () =>
      fetchMock.mock.calls.filter(([u]) => String(u).includes("/generate")).length;
    expect(generates()).toBe(1); // only Bob hit GitHub

    // Second call: Bob now counts as already-invited (free); Cal errors
    // (no_github) + Dee invited both consume the limit → done.
    const second = await provisionSectionWeek("ps", "mon_wed", 2, { limit: 2 });
    expect(second.done).toBe(true);
    expect(second.remaining).toBe(0);
    expect(second.total).toBe(4);
    expect(second.skipped).toBe(2); // Amy + Bob
    expect(second.invited).toBe(1); // Dee
    expect(second.errors).toBe(1); // Cal
    expect(generates()).toBe(2); // Bob (call 1) + Dee (call 2) — never Amy again
  });

  it("chunking: a fully-provisioned re-run is all skipped, done, GitHub untouched", async () => {
    scriptHappyGithub();
    await setTemplate("mon_wed", 2);
    await provisionSectionWeek("ps", "mon_wed", 2); // no limit: everyone processed
    fetchMock.mockClear();

    const rerun = await provisionSectionWeek("ps", "mon_wed", 2, { limit: 15 });
    expect(rerun.done).toBe(true);
    expect(rerun.remaining).toBe(0);
    expect(rerun.skipped).toBe(2); // Amy + Bob hold invited rows
    expect(rerun.errors).toBe(1); // Cal is retried (still no GitHub username)
    const githubWrites = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes("/generate")
    );
    expect(githubWrites).toHaveLength(0);
  });

  it("no limit (offline parity) processes every student in one call", async () => {
    scriptHappyGithub();
    await setTemplate("mon_wed", 2);
    const result = await provisionSectionWeek("ps", "mon_wed", 2);
    expect(result.done).toBe(true);
    expect(result.remaining).toBe(0);
    expect(result.total).toBe(3);
  });

  it("listWeeks returns the 13-week grid in order (admin tab feed)", async () => {
    const weeks = await listWeeks("mon_wed");
    expect(weeks.map((w) => w.quiz_number)).toEqual(
      Array.from({ length: WEEK_COUNT }, (_, i) => i + 1)
    );
  });
});
