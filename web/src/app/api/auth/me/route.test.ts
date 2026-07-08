import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// GET /api/auth/me route test: requireStudent first; the payload carries the
// FULL identity — including is_preview (the student-side PREVIEW banner keys
// off it) — plus the cosmetic section label / quiz heading, which degrade to
// null rather than failing the identity.

const requireStudentMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStudent: (req: unknown) => requireStudentMock(req),
}));

const getSectionLabelMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  getSectionLabel: (...a: unknown[]) => getSectionLabelMock(...a),
}));

const getModuleByIdMock = vi.fn();
vi.mock("@/lib/quiz/attempt", () => ({
  getModuleById: (...a: unknown[]) => getModuleByIdMock(...a),
}));

const healMock = vi.fn();
vi.mock("@/lib/quiz/advance", () => ({
  healSectionQuiz: (...a: unknown[]) => healMock(...a),
}));

import { GET } from "./route";

const IDENTITY = {
  access_code_id: "ac-1",
  student_id: "stu-1",
  name: "Jane Trojan",
  email: "jtrojan@usc.edu",
  section_id: "mon_wed",
  active_module_id: "mod-3",
  is_preview: false,
};

function req() {
  return new NextRequest("http://localhost/api/auth/me");
}

beforeEach(() => {
  requireStudentMock.mockReset().mockResolvedValue(IDENTITY);
  getSectionLabelMock.mockReset().mockResolvedValue("Peng — Mon/Wed 12:30pm");
  getModuleByIdMock
    .mockReset()
    .mockResolvedValue({ id: "mod-3", quiz_number: 3, label: "Quiz 3 — Loops" });
  healMock.mockReset().mockResolvedValue(null); // in sync by default
});

describe("GET /api/auth/me", () => {
  it("signed out → 401 before any lookup", async () => {
    requireStudentMock.mockRejectedValue(new HttpError(401, "unauthorized"));
    const r = await GET(req());
    expect(r.status).toBe(401);
    expect(getSectionLabelMock).not.toHaveBeenCalled();
  });

  it("carries the full identity INCLUDING is_preview=false for a real student", async () => {
    const d = await (await GET(req())).json();
    expect(d.ok).toBe(true);
    expect(d.identity).toEqual(IDENTITY);
    expect(d.identity.is_preview).toBe(false);
    expect(d.section_label).toBe("Peng — Mon/Wed 12:30pm");
    expect(d.active_quiz).toEqual({ quiz_number: 3, heading: "Quiz 3 — Loops" });
  });

  it("self-heal: a behind-schedule section refreshes identity + active_quiz", async () => {
    healMock.mockResolvedValue({ from_module_id: "mod-3", to_module_id: "mod-4" });
    getModuleByIdMock.mockResolvedValue({
      id: "mod-4",
      quiz_number: 4,
      label: "Quiz 4 — Functions",
    });
    const d = await (await GET(req())).json();
    expect(healMock).toHaveBeenCalledWith("mon_wed");
    expect(d.identity.active_module_id).toBe("mod-4");
    expect(getModuleByIdMock).toHaveBeenCalledWith("mod-4");
    expect(d.active_quiz.quiz_number).toBe(4);
  });

  it("self-heal: pinned module left alone; heal failure degrades to the stale view, never 500s", async () => {
    // pinned: identity not following the section's stale module
    requireStudentMock.mockResolvedValue({ ...IDENTITY, active_module_id: "mod-pinned" });
    healMock.mockResolvedValue({ from_module_id: "mod-3", to_module_id: "mod-4" });
    getModuleByIdMock.mockResolvedValue({ id: "mod-pinned", quiz_number: 9, label: "Quiz 9" });
    let d = await (await GET(req())).json();
    expect(d.identity.active_module_id).toBe("mod-pinned");

    // failure: identity still served
    requireStudentMock.mockResolvedValue(IDENTITY);
    healMock.mockRejectedValue(new Error("db down"));
    getModuleByIdMock.mockResolvedValue({ id: "mod-3", quiz_number: 3, label: "Quiz 3 — Loops" });
    const r = await GET(req());
    expect(r.status).toBe(200);
    d = await r.json();
    expect(d.identity).toEqual(IDENTITY);
  });

  it("self-heal: preview identities never trigger the heal", async () => {
    requireStudentMock.mockResolvedValue({ ...IDENTITY, is_preview: true });
    await GET(req());
    expect(healMock).not.toHaveBeenCalled();
  });

  it("carries is_preview=true for a preview session (the banner's trigger)", async () => {
    requireStudentMock.mockResolvedValue({
      ...IDENTITY,
      student_id: "stu-prev",
      name: "Peng (preview)",
      email: null,
      is_preview: true,
    });
    const d = await (await GET(req())).json();
    expect(d.identity.is_preview).toBe(true);
    expect(d.identity.name).toBe("Peng (preview)");
  });
});
