import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Accounts route-family tests (plan §4.5). The app is pseudonymous: requireAdmin
// is the FIRST line of EVERY verb (401 before any lib call), scope flows into
// every lib call, NO identity fields are ever accepted, Add mints (section
// only), Delete refuses preview accounts, reveal/re-mint return the code, and
// the export is the AT-RISK CSV (handle-keyed, no names/emails).

const requireAdminMock = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: (req: unknown) => requireAdminMock(req),
}));

const canActMock = vi.fn();
vi.mock("@/lib/core/sections", () => ({
  canActOnSection: (scope: string, id: string) => canActMock(scope, id),
}));

const mintAccountMock = vi.fn();
vi.mock("@/lib/core/identity", () => ({
  mintAccount: (...a: unknown[]) => mintAccountMock(...a),
}));

const updateSectionMock = vi.fn();
const deleteAccountMock = vi.fn();
const revealCodeMock = vi.fn();
const remintCodeMock = vi.fn();
const codesByAccountMock = vi.fn();
vi.mock("@/lib/core/accounts", () => ({
  updateAccountSection: (...a: unknown[]) => updateSectionMock(...a),
  deleteAccount: (...a: unknown[]) => deleteAccountMock(...a),
  revealCode: (...a: unknown[]) => revealCodeMock(...a),
  remintCode: (...a: unknown[]) => remintCodeMock(...a),
  codesByAccount: (...a: unknown[]) => codesByAccountMock(...a),
  toCsv: (
    columns: { header: string; get: (r: unknown) => unknown }[],
    rows: unknown[]
  ) =>
    [
      columns.map((c) => c.header).join(","),
      ...rows.map((r) => columns.map((c) => String(c.get(r) ?? "")).join(",")),
    ].join("\n") + "\n",
}));

const assembleMock = vi.fn();
vi.mock("./assemble", () => ({
  assembleRoster: (scope: string) => assembleMock(scope),
}));

import { GET as LIST } from "./route";
import { POST as ADD, PATCH as EDIT, DELETE as DEL } from "./account/route";
import { POST as REVEAL } from "./code/reveal/route";
import { POST as REMINT } from "./code/remint/route";
import { GET as EXPORT } from "./export/route";

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}
function jsonReq(url: string, method: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

// An at-risk row (never signed in) so the export includes it.
const SAMPLE_ROW = {
  id: "s1",
  handle: "S-AAA111",
  section_id: "mon_wed",
  section_label: "Mon/Wed",
  instructor_name: "Peng",
  has_code: true,
  created_on: "2026-01-01",
  first_login_on: null, // never signed in → at-risk
  instructor_note: "watch this one",
  checkin: null,
  in_class: { submitted: 1, held: 2, rate: 0.5 },
  quiz: { quiz_number: 3, committed: 4, required: 5 },
};

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  canActMock.mockReset().mockResolvedValue(true);
  mintAccountMock.mockReset().mockResolvedValue({ id: "s9", handle: "S-ABC234", code: "ABCD2345EFGH" });
  updateSectionMock.mockReset().mockResolvedValue(undefined);
  deleteAccountMock.mockReset().mockResolvedValue(undefined);
  revealCodeMock.mockReset().mockResolvedValue("ABCD2345EFGH");
  remintCodeMock.mockReset().mockResolvedValue("WXYZ6789JKLM");
  codesByAccountMock.mockReset().mockResolvedValue(new Map([["s1", "ABCD2345EFGH"]]));
  assembleMock.mockReset().mockResolvedValue({ sections: [], rows: [SAMPLE_ROW] });
});

describe("requireAdmin is the FIRST line of the whole family", () => {
  it("no/invalid admin cookie → 401 on every route, no lib call", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const responses = await Promise.all([
      LIST(get("/api/admin/accounts")),
      ADD(jsonReq("/api/admin/accounts/account", "POST", { section_id: "a" })),
      EDIT(jsonReq("/api/admin/accounts/account", "PATCH", { id: "s1", section_id: "a" })),
      DEL(jsonReq("/api/admin/accounts/account", "DELETE", { id: "s1" })),
      REVEAL(jsonReq("/api/admin/accounts/code/reveal", "POST", { account_id: "s1" })),
      REMINT(jsonReq("/api/admin/accounts/code/remint", "POST", { account_id: "s1" })),
      EXPORT(get("/api/admin/accounts/export")),
    ]);
    for (const r of responses) expect(r.status).toBe(401);
    expect(assembleMock).not.toHaveBeenCalled();
    expect(mintAccountMock).not.toHaveBeenCalled();
    expect(updateSectionMock).not.toHaveBeenCalled();
    expect(deleteAccountMock).not.toHaveBeenCalled();
    expect(revealCodeMock).not.toHaveBeenCalled();
    expect(remintCodeMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/accounts", () => {
  it("assembles with the caller's scope; raw codes NEVER in the list payload", async () => {
    const r = await LIST(get("/api/admin/accounts"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(assembleMock).toHaveBeenCalledWith("ps");
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0].has_code).toBe(true);
    expect(JSON.stringify(body)).not.toContain("ABCD2345");
    expect("code" in body.rows[0]).toBe(false);
  });
});

describe("POST/PATCH/DELETE /api/admin/accounts/account", () => {
  it("EMERGENCY add mints a pseudonymous account (section only, NO identity) + returns code/handle once", async () => {
    const r = await ADD(
      jsonReq("/api/admin/accounts/account", "POST", {
        name: "New Kid", // ignored — the app is pseudonymous
        email: "kid@usc.edu",
        section_id: "mon_wed",
      })
    );
    expect(r.status).toBe(200);
    expect(canActMock).toHaveBeenCalledWith("ps", "mon_wed");
    expect(mintAccountMock).toHaveBeenCalledWith({ section_id: "mon_wed" });
    const body = await r.json();
    expect(body.code).toBe("ABCD2345EFGH");
    expect(body.handle).toBe("S-ABC234");
  });

  it("add refuses an out-of-scope section (403) before minting", async () => {
    canActMock.mockResolvedValue(false);
    const r = await ADD(jsonReq("/api/admin/accounts/account", "POST", { section_id: "other" }));
    expect(r.status).toBe(403);
    expect(mintAccountMock).not.toHaveBeenCalled();
  });

  it("PATCH forwards ONLY a section move", async () => {
    const r = await EDIT(
      jsonReq("/api/admin/accounts/account", "PATCH", { id: "s1", section_id: "ya_a" })
    );
    expect(r.status).toBe(200);
    expect(updateSectionMock).toHaveBeenCalledWith("ps", "s1", "ya_a");
  });

  it("PATCH without an id → 400, no lib call", async () => {
    const r = await EDIT(jsonReq("/api/admin/accounts/account", "PATCH", { section_id: "x" }));
    expect(r.status).toBe(400);
    expect(updateSectionMock).not.toHaveBeenCalled();
  });

  it("DELETE forwards scope + id", async () => {
    const r = await DEL(jsonReq("/api/admin/accounts/account", "DELETE", { id: "s1" }));
    expect(r.status).toBe(200);
    expect(deleteAccountMock).toHaveBeenCalledWith("ps", "s1");
  });

  it("DELETE of a PREVIEW account is refused (400 preview_account)", async () => {
    deleteAccountMock.mockRejectedValueOnce(new HttpError(400, "preview_account"));
    const r = await DEL(jsonReq("/api/admin/accounts/account", "DELETE", { id: "prev" }));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("preview_account");
  });
});

describe("code reveal + re-mint", () => {
  it("reveal forwards scope and returns the raw code", async () => {
    const r = await REVEAL(jsonReq("/api/admin/accounts/code/reveal", "POST", { account_id: "s1" }));
    expect(r.status).toBe(200);
    expect(revealCodeMock).toHaveBeenCalledWith("ps", "s1");
    expect((await r.json()).code).toBe("ABCD2345EFGH");
  });

  it("re-mint returns the FRESH code (old one is dead)", async () => {
    const r = await REMINT(jsonReq("/api/admin/accounts/code/remint", "POST", { account_id: "s1" }));
    expect(r.status).toBe(200);
    expect(remintCodeMock).toHaveBeenCalledWith("ps", "s1");
    expect((await r.json()).code).toBe("WXYZ6789JKLM");
  });

  it("missing account_id → 400, no lib call", async () => {
    const r = await REVEAL(jsonReq("/api/admin/accounts/code/reveal", "POST", {}));
    expect(r.status).toBe(400);
    expect(revealCodeMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/accounts/export — the AT-RISK CSV", () => {
  it("streams a handle-keyed CSV with reasons + note flag, NO names/emails/codes", async () => {
    const r = await EXPORT(get("/api/admin/accounts/export"));
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/csv");
    expect(r.headers.get("Content-Disposition")).toContain("attachment");
    const text = await r.text();
    // Handle-keyed columns; NO identity or code columns.
    expect(text).toContain("handle");
    expect(text).toContain("reasons");
    expect(text).toContain("note_set");
    expect(text).not.toContain("access_code");
    expect(text).not.toContain("email");
    expect(text).not.toContain("ABCD2345");
    // The at-risk row (never signed in) is present with its handle + note flag.
    expect(text).toContain("S-AAA111");
    expect(text).toContain("Never signed in");
    expect(assembleMock).toHaveBeenCalledWith("ps");
  });

  it("?section out of scope → 403 before any assembly", async () => {
    canActMock.mockResolvedValue(false);
    const r = await EXPORT(get("/api/admin/accounts/export?section=ya_a"));
    expect(r.status).toBe(403);
    expect(canActMock).toHaveBeenCalledWith("ps", "ya_a");
    expect(assembleMock).not.toHaveBeenCalled();
  });
});
