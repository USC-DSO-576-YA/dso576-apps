import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Admin /api/admin/class/questions* route tests: requireAdmin is the FIRST
// line of every verb, editor payloads and JSON imports run through the REAL
// validation (invalid input → 400 with the validation message; nothing
// written), and { seed: true } imports the bundled starter bank. Only the
// DB-touching question functions are mocked — validation stays real so these
// tests exercise the true route behavior.

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const listQuestionsMock = vi.fn();
const createQuestionMock = vi.fn();
const updateQuestionMock = vi.fn();
const archiveQuestionMock = vi.fn();
const importQuestionsMock = vi.fn();
const exportQuestionsMock = vi.fn();
vi.mock("@/lib/class/questions", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/class/questions")>();
  return {
    ...real, // validateQuestionImport / parseImportPayload / QuestionValidationError stay REAL
    listQuestions: (...a: unknown[]) => listQuestionsMock(...a),
    createQuestion: (...a: unknown[]) => createQuestionMock(...a),
    updateQuestion: (...a: unknown[]) => updateQuestionMock(...a),
    archiveQuestion: (...a: unknown[]) => archiveQuestionMock(...a),
    importQuestions: (...a: unknown[]) => importQuestionsMock(...a),
    exportQuestions: (...a: unknown[]) => exportQuestionsMock(...a),
  };
});

import { GET, POST, PATCH, DELETE } from "./route";
import { GET as EXPORT, POST as IMPORT } from "./import/route";
import seedJson from "@/lib/class/questions.seed.json";

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}
function send(url: string, method: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

const VALID_QUESTION = {
  slug: "warmup",
  title: "Warm-up",
  prompt: "Think about it.",
  fields: [{ id: "response", type: "text", label: "Your response", required: true }],
  default_minutes: 5,
};

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  listQuestionsMock.mockReset().mockResolvedValue([]);
  createQuestionMock.mockReset().mockResolvedValue({ id: "q1", ...VALID_QUESTION });
  updateQuestionMock.mockReset().mockResolvedValue({ id: "q1", ...VALID_QUESTION });
  archiveQuestionMock.mockReset().mockResolvedValue(undefined);
  importQuestionsMock.mockReset().mockResolvedValue(1);
  exportQuestionsMock.mockReset().mockResolvedValue({ questions: [VALID_QUESTION] });
});

describe("requireAdmin is the FIRST line of every questions verb", () => {
  it("no admin cookie → 401 everywhere, bank untouched", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const responses = await Promise.all([
      GET(get("/api/admin/class/questions")),
      POST(send("/api/admin/class/questions", "POST", VALID_QUESTION)),
      PATCH(send("/api/admin/class/questions", "PATCH", { id: "q1", archived: false })),
      DELETE(get("/api/admin/class/questions?id=q1")),
      EXPORT(get("/api/admin/class/questions/import")),
      IMPORT(send("/api/admin/class/questions/import", "POST", { seed: true })),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "unauthorized" });
    }
    expect(listQuestionsMock).not.toHaveBeenCalled();
    expect(createQuestionMock).not.toHaveBeenCalled();
    expect(archiveQuestionMock).not.toHaveBeenCalled();
    expect(importQuestionsMock).not.toHaveBeenCalled();
    expect(exportQuestionsMock).not.toHaveBeenCalled();
  });
});

describe("bank CRUD", () => {
  it("GET returns the full bank incl. archived", async () => {
    listQuestionsMock.mockResolvedValue([{ id: "q1", archived: true }]);
    const r = await GET(get("/api/admin/class/questions"));
    const body = await r.json();
    expect(listQuestionsMock).toHaveBeenCalledWith(true);
    expect(body.questions).toHaveLength(1);
  });

  it("POST validates with the REAL validator — bad payload → 400 + message, nothing created", async () => {
    const r = await POST(
      send("/api/admin/class/questions", "POST", { slug: "x!", title: "", fields: [] })
    );
    expect(r.status).toBe(400);
    const body = await r.json();
    expect(String(body.error)).toMatch(/invalid slug/i);
    expect(createQuestionMock).not.toHaveBeenCalled();
  });

  it("POST creates a valid question (normalized by validation)", async () => {
    const r = await POST(send("/api/admin/class/questions", "POST", VALID_QUESTION));
    expect(r.status).toBe(200);
    expect(createQuestionMock).toHaveBeenCalledWith(
      expect.objectContaining({ slug: "warmup", title: "Warm-up" })
    );
  });

  it("PATCH lightweight ops (reorder / restore) skip full validation", async () => {
    await PATCH(send("/api/admin/class/questions", "PATCH", { id: "q1", sort_order: 4 }));
    expect(updateQuestionMock).toHaveBeenCalledWith("q1", { sort_order: 4 });
    await PATCH(send("/api/admin/class/questions", "PATCH", { id: "q1", archived: true }));
    expect(updateQuestionMock).toHaveBeenCalledWith("q1", { archived: true });
  });

  it("PATCH full edit re-validates (MCQ without >=2 choices → 400)", async () => {
    const r = await PATCH(
      send("/api/admin/class/questions", "PATCH", {
        id: "q1",
        slug: "warmup",
        title: "Warm-up",
        fields: [{ id: "pick", type: "mcq", label: "Pick", choices: [{ id: "a", text: "A" }] }],
      })
    );
    expect(r.status).toBe(400);
    expect(String((await r.json()).error)).toMatch(/>=2 choices/);
  });

  it("DELETE archives (soft) — never a hard delete", async () => {
    const r = await DELETE(get("/api/admin/class/questions?id=q9"));
    expect(r.status).toBe(200);
    expect(archiveQuestionMock).toHaveBeenCalledWith("q9");
  });
});

describe("JSON import / export", () => {
  it("import validates the whole payload — one bad question rejects the batch (400, no write)", async () => {
    const r = await IMPORT(
      send("/api/admin/class/questions/import", "POST", {
        questions: [VALID_QUESTION, { slug: "broken", title: "", fields: [] }],
      })
    );
    expect(r.status).toBe(400);
    expect(String((await r.json()).error)).toMatch(/needs a title/);
    expect(importQuestionsMock).not.toHaveBeenCalled();
  });

  it("import rejects duplicate slugs within the payload", async () => {
    const r = await IMPORT(
      send("/api/admin/class/questions/import", "POST", {
        questions: [VALID_QUESTION, VALID_QUESTION],
      })
    );
    expect(r.status).toBe(400);
    expect(String((await r.json()).error)).toMatch(/duplicate slug/);
  });

  it("a valid import forwards the parsed items + replaceAll", async () => {
    importQuestionsMock.mockResolvedValue(1);
    const r = await IMPORT(
      send("/api/admin/class/questions/import", "POST", {
        questions: [VALID_QUESTION],
        replaceAll: true,
      })
    );
    expect(r.status).toBe(200);
    expect((await r.json()).imported).toBe(1);
    expect(importQuestionsMock).toHaveBeenCalledWith(
      [expect.objectContaining({ slug: "warmup" })],
      true
    );
  });

  it("{ seed: true } imports the bundled starter bank (validated, not replaceAll)", async () => {
    const seedCount = (seedJson as { questions: unknown[] }).questions.length;
    importQuestionsMock.mockResolvedValue(seedCount);
    const r = await IMPORT(send("/api/admin/class/questions/import", "POST", { seed: true }));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.seeded).toBe(true);
    expect(body.imported).toBe(seedCount);
    const [items, replaceAll] = importQuestionsMock.mock.calls[0] as [{ slug: string }[], boolean];
    expect(items).toHaveLength(seedCount);
    expect(items.map((i) => i.slug)).toContain("end-of-class-reflection");
    expect(replaceAll).toBe(false);
  });

  it("GET export streams the bank as a JSON attachment", async () => {
    const r = await EXPORT(get("/api/admin/class/questions/import"));
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Disposition")).toBe('attachment; filename="questions.json"');
    const body = JSON.parse(await r.text()) as { questions: { slug: string }[] };
    expect(body.questions[0].slug).toBe("warmup");
  });
});
