import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// POST/GET /api/setup/provision route tests. requireStudent is mocked (session
// plumbing has its own suite); underneath, the REAL core/github runs against a
// mocked DB and a scripted global fetch — never the real GitHub API or DB.

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const state: {
  studentRow: unknown;
  repoRow: unknown;
  sectionRow: unknown;
  upserts: Record<string, unknown>[];
} = { studentRow: null, repoRow: null, sectionRow: null, upserts: [] };

function builder(table: string) {
  const result = () => {
    if (table === "students") return { data: state.studentRow, error: null };
    if (table === "cw_repos") return { data: state.repoRow, error: null };
    if (table === "sections") return { data: state.sectionRow, error: null };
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

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: (table: string) => builder(table) }),
}));

import { GET, POST } from "./route";

const IDENTITY = {
  access_code_id: "ac-1",
  student_id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  active_module_id: null,
};

const STUDENT_ROW = {
  id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  github_username: "jane-trojan",
};

const fetchMock = vi.fn();

function res(status: number, body: unknown = {}) {
  const r = {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(),
    text: async () => JSON.stringify(body),
    json: async () => body,
    clone: () => r,
  };
  return r;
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

function req(method: "GET" | "POST") {
  return new NextRequest("http://localhost/api/setup/provision", { method });
}

beforeEach(() => {
  requireStudentMock.mockReset();
  requireStudentMock.mockResolvedValue(IDENTITY);
  state.studentRow = { ...STUDENT_ROW };
  state.repoRow = null;
  state.sectionRow = { id: "mon_wed", instructors: { github_org: "USC-DSO-576-PS" } };
  state.upserts = [];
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

describe("auth guard (both verbs are requireStudent-first)", () => {
  it("signed out → 401 { error: unauthorized }, GitHub untouched", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    for (const handler of [GET, POST]) {
      const r = await handler(req(handler === GET ? "GET" : "POST"));
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "unauthorized" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST (the /setup completion seam: signup → provision week 1)", () => {
  it("provisions the signed-in student's 01-onboarding repo", async () => {
    scriptHappyGithub();
    const r = await POST(req("POST"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({
      ok: true,
      status: "invited",
      skipped: false,
      repo_full_name: "USC-DSO-576-PS/01-onboarding-jtrojan",
      org: "USC-DSO-576-PS",
      error: null,
    });
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({ __table: "cw_repos", kind: "01-onboarding" });
  });

  it("is idempotent: an existing invited row skips GitHub entirely", async () => {
    state.repoRow = {
      student_id: "stu-1",
      kind: "01-onboarding",
      repo_full_name: "USC-DSO-576-PS/01-onboarding-jtrojan",
      repo_url: "https://github.com/USC-DSO-576-PS/01-onboarding-jtrojan",
      github_username: "jane-trojan",
      org: "USC-DSO-576-PS",
      status: "invited",
      error: null,
    };
    const r = await POST(req("POST"));
    const body = await r.json();
    expect(body).toMatchObject({ ok: true, status: "invited", skipped: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.upserts).toEqual([]);
  });

  it("emailless student (NULL email) → clean not_provisionable, no GitHub call, 200", async () => {
    state.studentRow = { ...STUDENT_ROW, email: null };
    const r = await POST(req("POST"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({ ok: true, status: "error", error: "not_provisionable" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.upserts).toEqual([]);
  });

  it("PREVIEW student → not_provisionable even WITH an email/GitHub, no GitHub call (2026-07-07)", async () => {
    // Belt over the NULL-email suspenders: the preview_owner flag alone
    // refuses provisioning, so a preview student can never mint repos.
    state.studentRow = { ...STUDENT_ROW, preview_owner: "ps" };
    const r = await POST(req("POST"));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({
      ok: true,
      status: "error",
      error: "not_provisionable",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.upserts).toEqual([]);
  });

  it("GitHub failure → status error with the clean github_error code (raw text stays server-side)", async () => {
    vi.useFakeTimers(); // the 500 is retried with backoff before it's recorded
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && /\/repos\/[^/]+\/[^/]+$/.test(url)) return res(404);
      if (method === "POST" && url.includes("/generate")) return res(500, "secret internals");
      throw new Error(`unexpected fetch ${method} ${url}`);
    });
    const p = POST(req("POST"));
    await vi.runAllTimersAsync();
    const r = await p;
    vi.useRealTimers();
    const body = await r.json();
    expect(body).toMatchObject({ ok: true, status: "error", error: "github_error" });
    expect(JSON.stringify(body)).not.toContain("secret internals");
    // …but the row records it for the instructor.
    expect(String(state.upserts[0]?.error)).toContain("500");
  });

  it("unresolvable org (instructor without github_org) → clean org_error, GitHub untouched", async () => {
    state.sectionRow = { id: "mon_wed", instructors: { id: "ps", github_org: null } };
    const r = await POST(req("POST"));
    const body = await r.json();
    expect(body).toMatchObject({ ok: true, status: "error", error: "org_error", org: null });
    // The human message lands in the cw_repos row (admin-facing), not here.
    expect(String(state.upserts[0]?.error)).toContain("instructor ps has no github_org");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET (returning students see where they stand — no side effects)", () => {
  it("reports the recorded repo without touching GitHub", async () => {
    state.repoRow = {
      student_id: "stu-1",
      kind: "01-onboarding",
      repo_full_name: "USC-DSO-576-PS/01-onboarding-jtrojan",
      repo_url: "https://github.com/USC-DSO-576-PS/01-onboarding-jtrojan",
      github_username: "jane-trojan",
      org: "USC-DSO-576-PS",
      status: "invited",
      error: "should not leak",
    };
    const r = await GET(req("GET"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({
      ok: true,
      configured: true,
      provisionable: true,
      github_username: "jane-trojan",
      org: "USC-DSO-576-PS",
      repo: {
        status: "invited",
        repo_full_name: "USC-DSO-576-PS/01-onboarding-jtrojan",
      },
      expected: { repo_full_name: "USC-DSO-576-PS/01-onboarding-jtrojan" },
    });
    // Raw cw_repos.error text never reaches the browser.
    expect(JSON.stringify(body)).not.toContain("should not leak");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pre-provision: repo null, expected name still shown", async () => {
    const r = await GET(req("GET"));
    const body = await r.json();
    expect(body.repo).toBeNull();
    expect(body.expected.repo_full_name).toBe("USC-DSO-576-PS/01-onboarding-jtrojan");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("debug student: provisionable=false, expected null", async () => {
    state.studentRow = { ...STUDENT_ROW, email: null, github_username: null };
    const r = await GET(req("GET"));
    const body = await r.json();
    expect(body.provisionable).toBe(false);
    expect(body.expected).toBeNull();
  });

  it("unresolvable org (sectionless student): 200 with org/expected null — never a 500", async () => {
    state.studentRow = { ...STUDENT_ROW, section_id: null };
    const r = await GET(req("GET"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.org).toBeNull();
    expect(body.expected).toBeNull();
  });
});
