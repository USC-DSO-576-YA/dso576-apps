import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// /api/admin/quiz/sample-settings route tests (SAMPLE_QUIZZES_PLAN "Admin
// control"): requireAdmin is the FIRST line (GET + POST), POST validates
// before any write (E 1..50, override null|1..200 → bad_settings otherwise),
// and the happy path returns the refreshed COMPUTED row (S / supported /
// E_eff / R through the real samples.ts math), and — since 202618/202620 —
// the caller's SCOPE is threaded into both reads and writes so an instructor
// can only see and retune their OWN banks.

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const listMock = vi.fn();
const updateMock = vi.fn();
// buildSampleSettingsRow is pure — keep the real implementation so the
// computed fields in the mocked loader/updater exercise samples.ts for real.
vi.mock("@/lib/quiz/sampleSettings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/quiz/sampleSettings")>();
  return {
    ...actual,
    listSampleSettings: (scope?: unknown) => listMock(scope),
    updateSampleSettings: (id: string, s: unknown, scope?: unknown) =>
      updateMock(id, s, scope),
  };
});

import { buildSampleSettingsRow } from "@/lib/quiz/sampleSettings";
import { GET, POST } from "./route";

// Quiz 1 mid-cutover (the plan's target): seed S=12, override 2, E=6 over an
// 8-question legacy pool → S=2, supports 4, E_eff=4, R=min(12, 8)=8.
const MOD = {
  id: "m-quiz-01",
  quiz_number: 1,
  slug: "ps-quiz-01",
  instructor_id: "ps",
  label: "Quiz 1 — Foundations",
  required_count: 12,
  sample_size_override: 2,
  expected_samples: 6,
};

function get() {
  return new NextRequest("http://localhost/api/admin/quiz/sample-settings");
}
function post(body: unknown) {
  return new NextRequest("http://localhost/api/admin/quiz/sample-settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "all" });
  listMock.mockReset().mockResolvedValue([buildSampleSettingsRow(MOD, 8)]);
  updateMock
    .mockReset()
    .mockImplementation(
      (id: string, s: { sample_size_override: number | null; expected_samples: number }) =>
        Promise.resolve(buildSampleSettingsRow({ ...MOD, id, ...s }, 8))
    );
});

describe("requireAdmin is the FIRST line of /api/admin/quiz/sample-settings", () => {
  it("no admin cookie → 401, nothing loaded or written", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const responses = await Promise.all([
      GET(get()),
      POST(post({ module_id: MOD.id, sample_size_override: 2, expected_samples: 6 })),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "unauthorized" });
    }
    expect(listMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/quiz/sample-settings", () => {
  it("returns every module's settings + computed sizing", async () => {
    const r = await GET(get());
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.ok).toBe(true);
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toEqual({
      module_id: "m-quiz-01",
      quiz_number: 1,
      // The variant's unambiguous name + owner (202620) travel to the client so
      // the card can label "ps-quiz-01" rather than a bare quiz number.
      slug: "ps-quiz-01",
      instructor_id: "ps",
      label: "Quiz 1 — Foundations",
      required_count: 12,
      sample_size_override: 2,
      expected_samples: 6,
      pool_size: 8,
      sample_size: 2, // override wins over the seed's 12
      samples_supported: 4, // ceil(8 / 2)
      effective_expected: 4, // min(6, 4) — the pool caps the ladder
      required_total: 8, // min(2 × 6, 8) — completion stays reachable
    });
  });
});

describe("POST /api/admin/quiz/sample-settings", () => {
  it("rejects out-of-range / malformed settings (400 bad_settings) without writing", async () => {
    for (const bad of [
      null,
      {},
      { sample_size_override: 2, expected_samples: 6 }, // no module_id
      { module_id: MOD.id, sample_size_override: 2 }, // no expected_samples
      { module_id: MOD.id, sample_size_override: 2, expected_samples: 0 },
      { module_id: MOD.id, sample_size_override: 2, expected_samples: 51 },
      { module_id: MOD.id, sample_size_override: 2, expected_samples: 2.5 },
      { module_id: MOD.id, sample_size_override: 0, expected_samples: 6 },
      { module_id: MOD.id, sample_size_override: 201, expected_samples: 6 },
      { module_id: MOD.id, sample_size_override: "2", expected_samples: 6 },
      { module_id: MOD.id, expected_samples: 6 }, // override missing ≠ null
    ]) {
      const r = await POST(post(bad));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "bad_settings" });
    }
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("unknown module_id → 400 bad_settings (the UPDATE matched nothing)", async () => {
    updateMock.mockResolvedValue(null);
    const r = await POST(post({ module_id: "ghost", sample_size_override: 2, expected_samples: 6 }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "bad_settings" });
    expect(updateMock).toHaveBeenCalledWith(
      "ghost",
      { sample_size_override: 2, expected_samples: 6 },
      "all"
    );
  });

  it("saves an override + expected_samples and returns the refreshed computed row", async () => {
    const r = await POST(
      post({ module_id: MOD.id, sample_size_override: 2, expected_samples: 4 })
    );
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(updateMock).toHaveBeenCalledWith(
      MOD.id,
      { sample_size_override: 2, expected_samples: 4 },
      "all"
    );
    expect(body.ok).toBe(true);
    expect(body.row).toMatchObject({
      module_id: MOD.id,
      sample_size_override: 2,
      expected_samples: 4,
      pool_size: 8,
      sample_size: 2,
      samples_supported: 4,
      effective_expected: 4,
      required_total: 8, // min(2 × 4, 8)
    });
  });

  it("accepts a null override (= use the seed's required_count) and bound edges", async () => {
    const r = await POST(
      post({ module_id: MOD.id, sample_size_override: null, expected_samples: 1 })
    );
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.row).toMatchObject({
      sample_size_override: null,
      expected_samples: 1,
      sample_size: 12, // back to the seed S
      samples_supported: 1, // ceil(8 / 12)
      effective_expected: 1,
      required_total: 8, // min(12 × 1, 8)
    });
    for (const edge of [
      { sample_size_override: 1, expected_samples: 50 },
      { sample_size_override: 200, expected_samples: 1 },
    ]) {
      expect((await POST(post({ module_id: MOD.id, ...edge }))).status).toBe(200);
    }
  });
});

// --------------------------------------------------------------------------
// Owner scoping (202618/202620). Modules are per-instructor now, so the knob
// stopped being global: one instructor must not list or retune another's banks.
// --------------------------------------------------------------------------
describe("sample settings are scoped to the caller's own modules", () => {
  it("GET threads the admin scope into the list read", async () => {
    requireAdminMock.mockReturnValue({ scope: "ya" });
    await GET(get());
    expect(listMock).toHaveBeenCalledWith("ya");
  });

  it("super-admin still lists everything", async () => {
    requireAdminMock.mockReturnValue({ scope: "all" });
    await GET(get());
    expect(listMock).toHaveBeenCalledWith("all");
  });

  it("POST threads the admin scope into the write", async () => {
    requireAdminMock.mockReturnValue({ scope: "ya" });
    updateMock.mockResolvedValue(buildSampleSettingsRow(MOD, 8));
    const r = await POST(
      post({ module_id: "m-quiz-01", sample_size_override: 2, expected_samples: 6 })
    );
    expect(r.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      "m-quiz-01",
      { sample_size_override: 2, expected_samples: 6 },
      "ya"
    );
  });

  it("an out-of-scope module is indistinguishable from an unknown one", async () => {
    // The owner predicate rides inside the UPDATE, so a foreign module matches
    // zero rows -> null -> bad_settings. It must NOT leak that the row exists.
    requireAdminMock.mockReturnValue({ scope: "ya" });
    updateMock.mockResolvedValue(null);
    const r = await POST(
      post({ module_id: "m-someone-elses", sample_size_override: 2, expected_samples: 6 })
    );
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "bad_settings" });
  });
});
