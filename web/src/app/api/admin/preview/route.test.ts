import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// /api/admin/preview (+ /reset) route tests: requireAdmin is the FIRST line of
// every verb; owner scoping ('ps' can NEVER drive ya's preview row and vice
// versa; 'all' picks either via as, default ps); the POST resolves quiz_number
// → module id, configures the preview student, and sets the student session
// cookie (route-layer composition). core/preview + core/identity + lib/quiz
// are mocked — their own logic has its own suites.

const requireAdminMock = vi.fn();
const setStudentSessionCookieMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
  setStudentSessionCookie: (...a: unknown[]) => setStudentSessionCookieMock(...a),
}));

const getPreviewStudentMock = vi.fn();
const configurePreviewMock = vi.fn();
const resetPreviewAttemptMock = vi.fn();
vi.mock("@/lib/core/preview", () => ({
  isPreviewOwner: (v: unknown) => v === "ps" || v === "ya",
  getPreviewStudent: (...a: unknown[]) => getPreviewStudentMock(...a),
  configurePreview: (...a: unknown[]) => configurePreviewMock(...a),
  resetPreviewAttempt: (...a: unknown[]) => resetPreviewAttemptMock(...a),
}));

const ensurePersonalCodeMock = vi.fn();
const resolveStudentByCodeMock = vi.fn();
vi.mock("@/lib/core/identity", () => ({
  ensurePersonalCode: (...a: unknown[]) => ensurePersonalCodeMock(...a),
  resolveStudentByCode: (...a: unknown[]) => resolveStudentByCodeMock(...a),
}));

const getModuleByIdMock = vi.fn();
const getModuleByQuizNumberMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  getModuleById: (...a: unknown[]) => getModuleByIdMock(...a),
  getModuleByQuizNumber: (...a: unknown[]) => getModuleByQuizNumberMock(...a),
}));

import { GET, POST } from "./route";
import { POST as RESET } from "./reset/route";

const PS_STUDENT = {
  student_id: "stu-prev-ps",
  name: "Peng (preview)",
  preview_owner: "ps",
  section_id: "mon_wed",
  pinned_module_id: null,
  section_label: "Peng — Mon/Wed 12:30pm",
  section_module_id: "m3",
};

const YA_STUDENT = {
  ...PS_STUDENT,
  student_id: "stu-prev-ya",
  name: "Yeganeh (preview)",
  preview_owner: "ya",
};

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}
function post(url: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  setStudentSessionCookieMock.mockReset();
  getPreviewStudentMock
    .mockReset()
    .mockImplementation(async (owner: string) => (owner === "ya" ? YA_STUDENT : PS_STUDENT));
  configurePreviewMock.mockReset().mockResolvedValue(PS_STUDENT);
  resetPreviewAttemptMock.mockReset().mockResolvedValue(undefined);
  ensurePersonalCodeMock.mockReset().mockResolvedValue("WFG5DBNF");
  resolveStudentByCodeMock.mockReset().mockResolvedValue({
    access_code_id: "ac-prev",
    student_id: "stu-prev-ps",
    name: "Peng (preview)",
    email: null,
    section_id: "mon_wed",
    active_module_id: "m3",
    is_preview: true,
  });
  getModuleByIdMock.mockReset().mockImplementation(async (id: string) => {
    if (id === "m3") return { id: "m3", quiz_number: 3 };
    if (id === "m7") return { id: "m7", quiz_number: 7 };
    return null;
  });
  getModuleByQuizNumberMock.mockReset().mockImplementation(async (n: number) => {
    if (n === 7) return { id: "m7", quiz_number: 7 };
    if (n === 3) return { id: "m3", quiz_number: 3 };
    return null;
  });
});

describe("requireAdmin is the FIRST line of every preview verb", () => {
  it("no/invalid admin cookie → 401, nothing else runs", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    for (const [handler, req] of [
      [GET, get("/api/admin/preview")],
      [POST, post("/api/admin/preview", {})],
      [RESET, post("/api/admin/preview/reset", { quiz_number: 3 })],
    ] as const) {
      const r = await handler(req);
      expect(r.status).toBe(401);
    }
    expect(getPreviewStudentMock).not.toHaveBeenCalled();
    expect(configurePreviewMock).not.toHaveBeenCalled();
    expect(resetPreviewAttemptMock).not.toHaveBeenCalled();
  });
});

describe("owner scoping (ps ↔ ya isolation; 'all' drives either)", () => {
  it("scope ps → own preview row, always", async () => {
    const r = await GET(get("/api/admin/preview"));
    expect(r.status).toBe(200);
    expect(getPreviewStudentMock).toHaveBeenCalledWith("ps");
  });

  it("ps cannot drive ya's preview row (?as / body.as → 403) and vice versa", async () => {
    requireAdminMock.mockReturnValue({ scope: "ps" });
    expect((await GET(get("/api/admin/preview?as=ya"))).status).toBe(403);
    expect((await POST(post("/api/admin/preview", { as: "ya" }))).status).toBe(403);
    expect(
      (await RESET(post("/api/admin/preview/reset", { quiz_number: 3, as: "ya" }))).status
    ).toBe(403);

    requireAdminMock.mockReturnValue({ scope: "ya" });
    expect((await GET(get("/api/admin/preview?as=ps"))).status).toBe(403);

    expect(getPreviewStudentMock).not.toHaveBeenCalled();
    expect(resetPreviewAttemptMock).not.toHaveBeenCalled();
  });

  it("a redundant as naming the CALLER'S own scope is fine", async () => {
    requireAdminMock.mockReturnValue({ scope: "ya" });
    const r = await GET(get("/api/admin/preview?as=ya"));
    expect(r.status).toBe(200);
    expect(getPreviewStudentMock).toHaveBeenCalledWith("ya");
  });

  it("scope 'all' defaults to ps and can pick ya via ?as", async () => {
    requireAdminMock.mockReturnValue({ scope: "all" });
    await GET(get("/api/admin/preview"));
    expect(getPreviewStudentMock).toHaveBeenLastCalledWith("ps");
    await GET(get("/api/admin/preview?as=ya"));
    expect(getPreviewStudentMock).toHaveBeenLastCalledWith("ya");
  });

  it("scope 'all' with a garbage as → 400", async () => {
    requireAdminMock.mockReturnValue({ scope: "all" });
    expect((await GET(get("/api/admin/preview?as=admin"))).status).toBe(400);
  });
});

describe("GET /api/admin/preview — the current-state read", () => {
  it("assembles section label + pinned/section/effective quiz numbers", async () => {
    getPreviewStudentMock.mockResolvedValue({ ...PS_STUDENT, pinned_module_id: "m7" });
    const r = await GET(get("/api/admin/preview"));
    expect(await r.json()).toEqual({
      ok: true,
      owner: "ps",
      student_id: "stu-prev-ps",
      name: "Peng (preview)",
      section_id: "mon_wed",
      section_label: "Peng — Mon/Wed 12:30pm",
      pinned_quiz_number: 7,
      section_quiz_number: 3,
      effective_quiz_number: 7, // the pin wins (core/identity rule)
    });
  });

  it("no pin → the section's quiz is effective; no section → no quiz", async () => {
    const r = await GET(get("/api/admin/preview"));
    const d = await r.json();
    expect(d.pinned_quiz_number).toBeNull();
    expect(d.effective_quiz_number).toBe(3);

    getPreviewStudentMock.mockResolvedValue({
      ...PS_STUDENT,
      section_id: null,
      section_label: null,
      section_module_id: null,
    });
    const d2 = await (await GET(get("/api/admin/preview"))).json();
    expect(d2.section_label).toBeNull();
    expect(d2.effective_quiz_number).toBeNull();
  });
});

describe("POST /api/admin/preview — 'Start preview'", () => {
  it("resolves quiz_number → module id, configures, and sets the student session cookie", async () => {
    configurePreviewMock.mockResolvedValue({
      ...PS_STUDENT,
      section_id: "ya_a",
      section_label: "Yeganeh — Mon/Wed 11:00am",
      pinned_module_id: "m7",
    });
    const r = await POST(
      post("/api/admin/preview", { section_id: "ya_a", quiz_number: 7 })
    );
    expect(r.status).toBe(200);
    expect(configurePreviewMock).toHaveBeenCalledWith("ps", {
      section_id: "ya_a",
      module_id: "m7",
    });
    // The cookie is the whole point: the next student-page load IS the preview
    // student. It carries the access_code_id resolved from the minted code.
    expect(ensurePersonalCodeMock).toHaveBeenCalledWith("stu-prev-ps");
    expect(setStudentSessionCookieMock).toHaveBeenCalledTimes(1);
    expect(setStudentSessionCookieMock.mock.calls[0][1]).toEqual({
      access_code_id: "ac-prev",
    });
    const d = await r.json();
    expect(d.ok).toBe(true);
    expect(d.pinned_quiz_number).toBe(7);
    expect(d.section_id).toBe("ya_a");
  });

  it("quiz_number: null clears the pin; section_id: null clears the section", async () => {
    await POST(post("/api/admin/preview", { section_id: null, quiz_number: null }));
    expect(configurePreviewMock).toHaveBeenCalledWith("ps", {
      section_id: null,
      module_id: null,
    });
  });

  it("an omitted field keeps the current value", async () => {
    getPreviewStudentMock.mockResolvedValue({ ...PS_STUDENT, pinned_module_id: "m7" });
    await POST(post("/api/admin/preview", { section_id: "tue_thu" }));
    expect(configurePreviewMock).toHaveBeenCalledWith("ps", {
      section_id: "tue_thu",
      module_id: "m7", // untouched pin
    });
  });

  it("rejects a bad/unknown quiz number before configuring", async () => {
    for (const bad of [0, 14, 1.5, "x"]) {
      const r = await POST(post("/api/admin/preview", { quiz_number: bad }));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "bad_quiz_number" });
    }
    getModuleByQuizNumberMock.mockResolvedValue(null); // valid number, unseeded module
    const r = await POST(post("/api/admin/preview", { quiz_number: 7 }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "unknown_quiz" });
    expect(configurePreviewMock).not.toHaveBeenCalled();
    expect(setStudentSessionCookieMock).not.toHaveBeenCalled();
  });

  it("scope 'all' drives ya's row via body.as", async () => {
    requireAdminMock.mockReturnValue({ scope: "all" });
    configurePreviewMock.mockResolvedValue(YA_STUDENT);
    resolveStudentByCodeMock.mockResolvedValue({
      access_code_id: "ac-prev-ya",
      student_id: "stu-prev-ya",
      name: "Yeganeh (preview)",
      email: null,
      section_id: "mon_wed",
      active_module_id: "m3",
      is_preview: true,
    });
    const r = await POST(post("/api/admin/preview", { as: "ya", section_id: "mon_wed" }));
    expect(r.status).toBe(200);
    expect(configurePreviewMock.mock.calls[0][0]).toBe("ya");
    expect(setStudentSessionCookieMock.mock.calls[0][1]).toEqual({
      access_code_id: "ac-prev-ya",
    });
  });
});

describe("POST /api/admin/preview/reset", () => {
  it("resolves the quiz number and resets ONLY that module's attempt", async () => {
    const r = await RESET(post("/api/admin/preview/reset", { quiz_number: 7 }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, owner: "ps", quiz_number: 7 });
    expect(resetPreviewAttemptMock).toHaveBeenCalledWith("ps", "m7");
  });

  it("bad/unknown quiz number → 400, nothing deleted", async () => {
    expect((await RESET(post("/api/admin/preview/reset", { quiz_number: 99 }))).status).toBe(400);
    getModuleByQuizNumberMock.mockResolvedValue(null);
    expect((await RESET(post("/api/admin/preview/reset", { quiz_number: 7 }))).status).toBe(400);
    expect(resetPreviewAttemptMock).not.toHaveBeenCalled();
  });
});
