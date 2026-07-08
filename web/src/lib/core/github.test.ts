import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  ONBOARDING_KIND,
  githubConfigured,
  repoOwner,
  templateRepo,
  studentRepoName,
  htmlUrl,
  cloneUrl,
  repoExists,
  inviteCollaborator,
  resolveOrgForSection,
  provisionRepo,
  repairReposForUsernameChange,
  expectedRepo,
  type ProvisionableStudent,
  type RepoRow,
} from "./github";

// core/github tests (plan phase 4): org resolution (student → section →
// instructors.github_org, STRICT — no silent default), repo naming, idempotent
// skip, the debug-student non-provisionable rule, transient-failure retries,
// and the username-change repair. NEVER calls the real GitHub API or DB: the
// db module is mocked per-table and global fetch is a scripted stub.

// ---- fake db ---------------------------------------------------------------
// Per-table results, configured per test. The chainable builder mirrors the
// calls github.ts makes: select().eq()[.eq()].maybeSingle(), upsert(),
// select().eq().order() (awaited list), and update().eq().eq() (awaited).

const state: {
  sectionRow: unknown; // sections.maybeSingle result
  repoRow: unknown; // cw_repos.maybeSingle result
  repoList: unknown[]; // cw_repos list result (select…order)
  studentRow: unknown; // students.maybeSingle result
  upserts: Record<string, unknown>[];
  updates: Record<string, unknown>[];
  sectionQueryError: string | null;
} = {
  sectionRow: null,
  repoRow: null,
  repoList: [],
  studentRow: null,
  upserts: [],
  updates: [],
  sectionQueryError: null,
};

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
    order: async () => ({ data: table === "cw_repos" ? state.repoList : [], error: null }),
    maybeSingle: async () => result(),
    upsert: async (row: Record<string, unknown>) => {
      state.upserts.push({ __table: table, ...row });
      return { error: null };
    },
    update: (row: Record<string, unknown>) => {
      state.updates.push({ __table: table, ...row });
      const chain = {
        eq: () => chain,
        then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
      };
      return chain;
    },
  };
  return b;
}

vi.mock("../db", () => ({
  getServiceClient: () => ({ from: (table: string) => builder(table) }),
}));

// ---- fake GitHub -----------------------------------------------------------

function res(status: number, body: unknown = {}, hdrs: Record<string, string> = {}) {
  const r = {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(hdrs),
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => body,
    clone: () => r,
  };
  return r;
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
  state.sectionRow = { id: "ya_a", instructors: { id: "ya", github_org: "USC-DSO-576-YA" } };
  state.repoRow = null;
  state.repoList = [];
  state.studentRow = null;
  state.upserts = [];
  state.updates = [];
  state.sectionQueryError = null;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GITHUB_PROVISION_TOKEN", "test-token");
  vi.stubEnv("GITHUB_TEMPLATE_REPO", "USC-DSO-576-PS/01-onboarding-template");
  vi.stubEnv("GITHUB_REPO_OWNER", "USC-DSO-576-PS");
});

afterEach(() => {
  vi.useRealTimers();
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

describe("resolveOrgForSection (student → section → instructors.github_org, STRICT)", () => {
  it("returns the instructor's org for a real section", async () => {
    expect(await resolveOrgForSection("ya_a")).toBe("USC-DSO-576-YA");
  });

  it("throws (never a default org) for a sectionless student", async () => {
    await expect(resolveOrgForSection(null)).rejects.toThrow(/student has no section/);
  });

  it("throws for an unknown section id", async () => {
    state.sectionRow = null;
    await expect(resolveOrgForSection("nope")).rejects.toThrow(
      /could not resolve GitHub org for section nope: unknown section/
    );
  });

  it("throws for the debug/shared section (no instructor)", async () => {
    state.sectionRow = { id: "debug", instructors: null };
    await expect(resolveOrgForSection("debug")).rejects.toThrow(/has no instructor/);
  });

  it("names the instructor when github_org is missing", async () => {
    state.sectionRow = { id: "16313", instructors: { id: "ya", github_org: null } };
    await expect(resolveOrgForSection("16313")).rejects.toThrow(
      /section 16313: instructor ya has no github_org/
    );
  });

  it("throws when the section query itself errors", async () => {
    state.sectionQueryError = "boom";
    await expect(resolveOrgForSection("ya_a")).rejects.toThrow(
      /section lookup failed \(boom\)/
    );
  });
});

describe("githubFetch retry/backoff (transient GitHub failures)", () => {
  const COORDS = { owner: "O", repo: "R" };

  it("retries a 5xx then succeeds", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(res(500, "kaboom")).mockResolvedValueOnce(res(200));
    const p = repoExists(COORDS);
    await vi.runAllTimersAsync();
    expect(await p).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a network error then succeeds", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(res(200));
    const p = repoExists(COORDS);
    await vi.runAllTimersAsync();
    expect(await p).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("honors Retry-After on 429 (waits exactly that long)", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(res(429, "slow down", { "retry-after": "3" }))
      .mockResolvedValueOnce(res(200));
    const p = repoExists(COORDS);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(fetchMock).toHaveBeenCalledTimes(1); // still waiting
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("caps a huge Retry-After (serverless-safe)", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(res(429, "slow down", { "retry-after": "9999" }))
      .mockResolvedValueOnce(res(200));
    const p = repoExists(COORDS);
    await vi.advanceTimersByTimeAsync(6_000); // the cap, not 9999s
    expect(await p).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a 403 secondary rate limit (body-sniffed)", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(res(403, "You have exceeded a secondary rate limit …"))
      .mockResolvedValueOnce(res(200));
    const p = repoExists(COORDS);
    await vi.runAllTimersAsync();
    expect(await p).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a plain 403 (real permission denial) fails immediately", async () => {
    fetchMock.mockResolvedValue(res(403, "Resource not accessible by integration"));
    await expect(repoExists(COORDS)).rejects.toThrow(/repoExists 403/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("non-retryable statuses fail immediately (401/404/422)", async () => {
    fetchMock.mockResolvedValue(res(401, "bad credentials"));
    await expect(repoExists(COORDS)).rejects.toThrow(/repoExists 401/);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset().mockResolvedValue(res(404));
    expect(await repoExists(COORDS)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset().mockResolvedValue(res(422, "validation failed"));
    await expect(inviteCollaborator(COORDS, "octocat")).rejects.toThrow(
      /inviteCollaborator 422/
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up after 2 retries (3 attempts total)", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(res(500, "kaboom"));
    const p = repoExists(COORDS).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect(String(await p)).toContain("repoExists 500");
    expect(fetchMock).toHaveBeenCalledTimes(3);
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
    vi.useFakeTimers(); // the 500 is retried (with backoff) before it's recorded
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && /\/repos\/[^/]+\/[^/]+$/.test(url)) return res(404);
      if (method === "POST" && url.includes("/generate")) return res(500, "kaboom");
      throw new Error(`unexpected fetch ${method} ${url}`);
    });
    const p = provisionRepo(STUDENT);
    await vi.runAllTimersAsync();
    const r = await p;
    expect(r.status).toBe("error");
    expect(r.error).toBe("github_error");
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({ __table: "cw_repos", status: "error" });
    expect(String(state.upserts[0].error)).toContain("createFromTemplate 500");
  });
});

describe("provisionRepo org-resolution failure (wrong-org fallback is DEAD)", () => {
  it("records an error row with the human message; GitHub is never touched", async () => {
    state.sectionRow = { id: "ya_a", instructors: { id: "ya", github_org: null } };
    const r = await provisionRepo(STUDENT);
    expect(r).toMatchObject({
      status: "error",
      error: "org_error",
      repo_url: null,
      repo_full_name: null,
      org: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({ __table: "cw_repos", status: "error", org: null });
    expect(String(state.upserts[0].error)).toContain(
      "could not resolve GitHub org for section ya_a: instructor ya has no github_org"
    );
  });

  it("an existing invited row still short-circuits BEFORE org resolution", async () => {
    state.sectionRow = null; // org resolution would fail…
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
    const r = await provisionRepo(STUDENT); // …but the recorded row wins
    expect(r).toMatchObject({ status: "invited", skipped: true });
    expect(state.upserts).toEqual([]);
  });
});

describe("repairReposForUsernameChange (admin corrected a github username)", () => {
  const INVITED: RepoRow = {
    student_id: "stu-1",
    kind: "01-onboarding",
    repo_full_name: "USC-DSO-576-YA/01-onboarding-jtrojan",
    repo_url: "https://github.com/USC-DSO-576-YA/01-onboarding-jtrojan",
    github_username: "old-name",
    org: "USC-DSO-576-YA",
    status: "invited",
    error: null,
  };

  it("flips invited rows to error and revokes the old username's access", async () => {
    state.repoList = [
      INVITED,
      { ...INVITED, kind: "02", status: "error", error: "old failure" }, // untouched
    ];
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && url.includes("/invitations")) {
        return res(200, [
          { id: 7, invitee: { login: "Old-Name" } }, // case-insensitive match
          { id: 8, invitee: { login: "someone-else" } },
        ]);
      }
      if (method === "DELETE") return res(204);
      throw new Error(`unexpected fetch ${method} ${url}`);
    });

    await repairReposForUsernameChange("stu-1", "old-name");

    // Only the invited row flipped, with the re-provision message.
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]).toMatchObject({ __table: "cw_repos", status: "error" });
    expect(String(state.updates[0].error)).toBe(
      "github username changed from old-name — re-provision"
    );

    // Pending invitation 7 cancelled (not someone-else's 8), collaborator removed.
    const deletes = fetchMock.mock.calls
      .filter(([, init]) => (init as { method?: string } | undefined)?.method === "DELETE")
      .map(([u]) => String(u));
    expect(deletes).toEqual([
      "https://api.github.com/repos/USC-DSO-576-YA/01-onboarding-jtrojan/invitations/7",
      "https://api.github.com/repos/USC-DSO-576-YA/01-onboarding-jtrojan/collaborators/old-name",
    ]);
  });

  it("GitHub failures never block: rows are still flipped (revoke is best-effort)", async () => {
    vi.useFakeTimers(); // network errors are retried before being swallowed
    state.repoList = [INVITED];
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const p = repairReposForUsernameChange("stu-1", "old-name");
    await vi.runAllTimersAsync();
    await p; // resolves — never throws for GitHub reasons
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]).toMatchObject({ status: "error" });
  });

  it("no token → rows flipped, GitHub untouched", async () => {
    vi.stubEnv("GITHUB_PROVISION_TOKEN", "");
    state.repoList = [INVITED];
    await repairReposForUsernameChange("stu-1", "old-name");
    expect(state.updates).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no invited rows → complete no-op", async () => {
    state.repoList = [{ ...INVITED, status: "error", error: "boom" }];
    await repairReposForUsernameChange("stu-1", "old-name");
    expect(state.updates).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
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
