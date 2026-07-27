import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Landing-toggle route tests (plan §4.8, Peng 2026-07-27): requireAdmin is the
// FIRST line (GET + POST), POST validates the enum before any write, and the
// default (missing row) is "auto". Any admin scope may toggle — it's a benign
// global, so there is no section check to bypass.

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const getLandingModeMock = vi.fn();
const setLandingModeMock = vi.fn();
// isLandingMode + resolveLandingPath are pure — use the real implementations so
// the route's validation/resolution is exercised end-to-end.
vi.mock("@/lib/core/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/core/settings")>();
  return {
    ...actual,
    getLandingMode: () => getLandingModeMock(),
    setLandingMode: (mode: string) => setLandingModeMock(mode),
  };
});

import { GET, POST } from "./route";

function get() {
  return new NextRequest("http://localhost/api/admin/settings/landing");
}
function post(body: unknown) {
  return new NextRequest("http://localhost/api/admin/settings/landing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "all" });
  getLandingModeMock.mockReset().mockResolvedValue("auto");
  setLandingModeMock.mockReset().mockResolvedValue(undefined);
});

describe("GET /api/admin/settings/landing", () => {
  it("401 before any read when the admin cookie is missing", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const r = await GET(get());
    expect(r.status).toBe(401);
    expect(getLandingModeMock).not.toHaveBeenCalled();
  });

  it("returns the current mode (default auto) + what auto resolves to", async () => {
    const r = await GET(get());
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.mode).toBe("auto");
    expect(["/setup", "/hw"]).toContain(body.auto_resolves_to);
  });

  it("reflects a forced mode from the store", async () => {
    getLandingModeMock.mockResolvedValue("hw");
    const body = await (await GET(get())).json();
    expect(body.mode).toBe("hw");
  });
});

describe("POST /api/admin/settings/landing", () => {
  it("401 before any write when the admin cookie is missing", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const r = await POST(post({ mode: "hw" }));
    expect(r.status).toBe(401);
    expect(setLandingModeMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid mode (400) without writing", async () => {
    for (const bad of [{ mode: "home" }, { mode: "" }, {}, { mode: 2 }]) {
      const r = await POST(post(bad));
      expect(r.status).toBe(400);
      expect((await r.json()).error).toBe("bad_mode");
    }
    expect(setLandingModeMock).not.toHaveBeenCalled();
  });

  it("accepts each valid mode and persists it", async () => {
    for (const mode of ["auto", "setup", "hw"] as const) {
      const r = await POST(post({ mode }));
      expect(r.status).toBe(200);
      expect((await r.json()).mode).toBe(mode);
      expect(setLandingModeMock).toHaveBeenCalledWith(mode);
    }
  });
});
