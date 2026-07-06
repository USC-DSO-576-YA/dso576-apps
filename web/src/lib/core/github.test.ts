import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  ONBOARDING_KIND,
  githubConfigured,
  repoOwner,
  templateRepo,
  studentRepoName,
  htmlUrl,
  cloneUrl,
  resolveOrgForSection,
  provisionRepo,
  expectedRepo,
  type ProvisionableStudent,
} from "./github";

// core/github tests (plan phase 4): org resolution (student → section →
// instructors.github_org → fallback), repo naming, idempotent skip, and the
// debug-student non-provisionable rule. NEVER calls the real GitHub API or DB:
// the db module is mocked per-table and global fetch is a scripted stub.

// ---- fake db ---------------------------------------------------------------
// Per-table results, configured per test. The chainable builder mirrors the
// calls github.ts makes: select().eq()[.eq()].maybeSingle() and upsert().

const state: {
  sectionRow: unknown; // sections.maybeSingle result
  repoRow: unknown; // cw_repos.maybeSingle result
  studentRow: unknown; // students.maybeSingle result
  upserts: Record<string, unknown>[];
  sectionQueryError: string | null;
} = { sectionRow: null, repoRow: null, studentRow: null, upserts: [], sectionQueryError: null };

function builder(table: string) {
  const result = () => {
    if (table === "sections") {
      if (state.sectionQueryError) return { data: null, error: { message: state.sectionQueryError } };
      return { data: state.sectionRow, error: null };
    }
    if (table === "cw_repos") return { data: state.repoRow, error: null };
    if (table === "students") return { data: state.studentRow, error: null };
    return { data: null, error: null };
  };
  const b = {
    select: () => b,
    eq: () => b,
    order: () => b,
    maybeSingle: async () => result(),
    upsert: async (row: Record<string, unknown>) => {
      state.upserts.push({ __table: table, ...row });
      return { error: null };
    },
  };
  return b;
}

vi.mock("../db", () => ({
  getServiceClient: () => ({ from: (table: string) => builder(table) }),
}));

// ---- fake GitHub -----------------------------------------------------------

function res(status: number, body: unknown = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

const fetchMock = vi.fn();

const STUDENT: ProvisionableStudent = {
  id: "stu-1",
  name: "Jane Trojan",
  email: "JTrojan@usc.edu",
  section_id: "ya_a",
  github_username: "jane-trojan",
};

beforeEach(() => {
  state.sectionRow = { id: "ya_a", instructors: { github_org: "USC-DSO-576-YA" } };
  state.repoRow = null;
  state.studentRow = null;
  state.upserts = [];
  state.sectionQueryError = null;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GITHUB_PROVISION_TOKEN", "test-token");
  vi.stubEnv("GITHUB_TEMPLATE_REPO", "USC-DSO-576-PS/01-onboarding-template");
  vi.stubEnv("GITHUB_REPO_OWNER", "USC-DSO-576-PS");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("config helpers", () => {
  it("githubConfigured tracks GITHUB_PROVISION_TOKEN", () => {
    expect(githubConfigured()).toBe(true);
    vi.stubEnv("GITHUB_PROVISION_TOKEN", "");
    expect(githubConfigured()).toBe(false);
  });

  it("repoOwner: explicit org beats GITHUB_REPO_OWNER beats the constant", () => {
    expect(repoOwner("USC-DSO-576-YA")).toBe("USC-DSO-576-YA");
    expect(repoOwner(null)).toBe("USC-DSO-576-PS");
    vi.stubEnv("GITHUB_REPO_OWNER", "Some-Org");
    expect(repoOwner()).toBe("Some-Org");
    vi.stubEnv("GITHUB_REPO_OWNER", "");
    expect(repoOwner()).toBe("USC-DSO-576-PS");
  });

  it("templateRepo parses GITHUB_TEMPLATE_REPO (week-1 default)", () => {
    expect(templateRepo()).toEqual({ owner: "USC-DSO-576-PS", repo: "01-onboarding-template" });
    vi.stubEnv("GITHUB_TEMPLATE_REPO", "");
    expect(templateRepo()).toEqual({ owner: "USC-DSO-576-PS", repo: "01-onboarding-template" });
  });

  it("studentRepoName = <prefix>-<uscId> (kind IS the prefix; no env prefix)", () => {
    expect(studentRepoName("01-onboarding", "jtrojan")).toBe("01-onboarding-jtrojan");
    expect(studentRepoName("03", "john-doe")).toBe("03-john-doe");
  });

  it("html/clone urls", () => {
    const c = { owner: "O", repo: "R" };
    expect(htmlUrl(c)).toBe("https://github.com/O/R");
    expect(cloneUrl(c)).toBe("https://github.com/O/R.git");
  });
});

describe("resolveOrgForSection (student → section → instructors.github_org)", () => {
  it("returns the instructor's org for a real section", async () => {
    expect(await resolveOrgForSection("ya_a")).toBe("USC-DSO-576-YA");
  });

  it("falls back to GITHUB_REPO_OWNER for a null/unknown/debug section", async () => {
    expect(await resolveOrgForSection(null)).toBe("USC-DSO-576-PS");
    state.sectionRow = null; // unknown section id
    expect(await resolveOrgForSection("nope")).toBe("USC-DSO-576-PS");
    state.sectionRow = { id: "debug", instructors: null }; // shared bucket, no instructor
    expect(await resolveOrgForSection("debug")).toBe("USC-DSO-576-PS");
  });

  it("falls back (never throws) when the section query errors", async () => {
    state.sectionQueryError = "boom";
    expect(await resolveOrgForSection("ya_a")).toBe("USC-DSO-576-PS");
  });
});

describe("provisionRepo preconditions (clean errors, no throw, no side effects)", () => {
  it("no token → not_configured; nothing touched", async () => {
    vi.stubEnv("GITHUB_PROVISION_TOKEN", "");
    const r = await provisionRepo(STUDENT);
    expect(r).toMatchObject({ status: "error", error: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.upserts).toEqual([]);
  });

  it("debug student (NULL email) → not_provisionable; nothing touched", async () => {
    const r = await provisionRepo({ ...STUDENT, email: null });
    expect(r).toMatchObject({ status: "error", error: "not_provisionable" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.upserts).toEqual([]);
  });

  it("no GitHub username → no_github; nothing touched", async () => {
    const r = await provisionRepo({ ...STUDENT, github_username: null });
    expect(r).toMatchObject({ status: "error", error: "no_github" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.upserts).toEqual([]);
  });
});

describe("provisionRepo idempotency", () => {
  it("an existing invited row short-circuits: skipped, GitHub untouched", async () => {
    state.repoRow = {
      student_id: "stu-1",
      kind: ONBOARDING_KIND,
      repo_full_name: "USC-DSO-576-YA/01-onboarding-jtrojan",
      repo_url: "https://github.com/USC-DSO-576-YA/01-onboarding-jtrojan",
      github_username: "jane-trojan",
      org: "USC-DSO-576-YA",
      status: "invited",
      error: null,
    };
    const r = await provisionRepo(STUDENT);
    expect(r).toMatchObject({
      status: "invited",
      skipped: true,
      repo_full_name: "USC-DSO-576-YA/01-onboarding-jtrojan",
      org: "USC-DSO-576-YA",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.upserts).toEqual([]);
  });

  it("an existing ERROR row is retried (not skipped)", async () => {
    state.repoRow = {
      student_id: "stu-1",
      kind: ONBOARDING_KIND,
      repo_full_name: "USC-DSO-576-YA/01-onboarding-jtrojan",
      repo_url: "https://github.com/USC-DSO-576-YA/01-onboarding-jtrojan",
      github_username: "jane-trojan",
      org: "USC-DSO-576-YA",
      status: "error",
      error: "old failure",
    };
    scriptHappyGithub();
    const r = await provisionRepo(STUDENT);
    expect(r.status).toBe("invited");
    expect(r.skipped).toBeUndefined();
    expect(state.upserts).toHaveLength(1);
  });
});

// Script the GitHub REST endpoints for a clean run: repo missing → generated
// from template → collaborator invited → org membership pending.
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

describe("provisionRepo happy path", () => {
  it("creates <kind>-<uscId(email)> in the SECTION'S org and records invited", async () => {
    scriptHappyGithub();
    const r = await provisionRepo(STUDENT);
    expect(r).toEqual({
      status: "invited",
      repo_url: "https://github.com/USC-DSO-576-YA/01-onboarding-jtrojan",
      repo_full_name: "USC-DSO-576-YA/01-onboarding-jtrojan",
      org: "USC-DSO-576-YA",
    });

    // The generate call targeted the WEEK-1 template and the student's org.
    const gen = fetchMock.mock.calls.find(([u]) => String(u).includes("/generate"))!;
    expect(String(gen[0])).toContain(
      "/repos/USC-DSO-576-PS/01-onboarding-template/generate"
    );
    const genBody = JSON.parse((gen[1] as { body: string }).body);
    expect(genBody).toMatchObject({
      owner: "USC-DSO-576-YA",
      name: "01-onboarding-jtrojan",
      private: true,
    });

    // cw_repos row: kind = prefix, org recorded, status invited.
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({
      __table: "cw_repos",
      student_id: "stu-1",
      kind: "01-onboarding",
      repo_full_name: "USC-DSO-576-YA/01-onboarding-jtrojan",
      github_username: "jane-trojan",
      org: "USC-DSO-576-YA",
      status: "invited",
      error: null,
    });
  });

  it("uscId edge case flows into the repo name (dots collapse to hyphens)", async () => {
    scriptHappyGithub();
    const r = await provisionRepo({ ...STUDENT, email: "John.Q..Doe@usc.edu" });
    expect(r.repo_full_name).toBe("USC-DSO-576-YA/01-onboarding-john-q-doe");
  });

  it("an already-existing repo is not re-generated (only invites run)", async () => {
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && /\/repos\/[^/]+\/[^/]+$/.test(url)) return res(200);
      if (method === "PUT" && url.includes("/collaborators/")) return res(204);
      if (method === "PUT" && url.includes("/memberships/")) return res(200, { state: "active" });
      throw new Error(`unexpected fetch ${method} ${url}`);
    });
    const r = await provisionRepo(STUDENT);
    expect(r.status).toBe("invited");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/generate"))).toBe(false);
  });

  it("a failed org invite is best-effort: still invited", async () => {
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && /\/repos\/[^/]+\/[^/]+$/.test(url)) return res(200);
      if (method === "PUT" && url.includes("/collaborators/")) return res(204);
      if (method === "PUT" && url.includes("/memberships/")) return res(403, "forbidden");
      throw new Error(`unexpected fetch ${method} ${url}`);
    });
    const r = await provisionRepo(STUDENT);
    expect(r.status).toBe("invited");
    expect(state.upserts[0]).toMatchObject({ status: "invited" });
  });
});

describe("provisionRepo GitHub failure", () => {
  it("records status=error (message stored server-side) and returns github_error — no throw", async () => {
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && /\/repos\/[^/]+\/[^/]+$/.test(url)) return res(404);
      if (method === "POST" && url.includes("/generate")) return res(500, "kaboom");
      throw new Error(`unexpected fetch ${method} ${url}`);
    });
    const r = await provisionRepo(STUDENT);
    expect(r.status).toBe("error");
    expect(r.error).toBe("github_error");
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({ __table: "cw_repos", status: "error" });
    expect(String(state.upserts[0].error)).toContain("createFromTemplate 500");
  });
});

describe("expectedRepo (pre-provision naming for /hw and the clone command)", () => {
  it("names the repo without touching anything", () => {
    const e = expectedRepo("03", "jtrojan@usc.edu", "USC-DSO-576-YA")!;
    expect(e.repo_full_name).toBe("USC-DSO-576-YA/03-jtrojan");
    expect(e.clone_url).toBe("https://github.com/USC-DSO-576-YA/03-jtrojan.git");
    expect(e.folder).toBe("03-jtrojan");
  });

  it("is null for a debug student (no email → no repo name)", () => {
    expect(expectedRepo(ONBOARDING_KIND, null)).toBeNull();
  });
});
