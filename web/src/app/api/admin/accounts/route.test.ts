import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "@/lib/http";

// Roster + enrollment route-family tests (plan §4/§6): requireAdmin is the
// FIRST line of EVERY verb (401 before any lib/composition call), scope flows
// into every lib call (ps/ya restricted to their sections — enforced in
// core/accounts, surfacing as 403 here), the GitHub inline edit forwards through
// the admin-only PATCH path, re-mint returns the fresh code, the CSV import
// forwards section+csv and returns the report, export streams CSV with codes,
// and the enrollment lock toggle validates + forwards. Libs are mocked — their
// own behavior is covered in lib/core/accounts.test.ts and the participation
// tests.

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

const addAccountMock = vi.fn();
const updateAccountMock = vi.fn();
const revealCodeMock = vi.fn();
const remintCodeMock = vi.fn();
const importCsvMock = vi.fn();
const setEnrollmentMock = vi.fn();
const codesByAccountMock = vi.fn();
vi.mock("@/lib/core/accounts", () => ({
  addAccount: (...a: unknown[]) => addAccountMock(...a),
  updateAccount: (...a: unknown[]) => updateAccountMock(...a),
  revealCode: (...a: unknown[]) => revealCodeMock(...a),
  remintCode: (...a: unknown[]) => remintCodeMock(...a),
  importRosterCsv: (...a: unknown[]) => importCsvMock(...a),
  setEnrollmentOpen: (...a: unknown[]) => setEnrollmentMock(...a),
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
import { POST as ADD, PATCH as EDIT } from "./account/route";
import { POST as REVEAL } from "./code/reveal/route";
import { POST as REMINT } from "./code/remint/route";
import { POST as IMPORT } from "./import/route";
import { GET as EXPORT } from "./export/route";
import { POST as ENROLLMENT } from "../enrollment/route";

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

const SAMPLE_ROW = {
  id: "s1",
  name: "Ada",
  email: "ada@usc.edu",
  section_id: "mon_wed",
  section_label: "Mon/Wed",
  instructor_name: "Peng",
  github_username: "ada-l",
  on_roster: true,
  created_at: null,
  has_code: true,
  repo_status: "invited",
  repo_url: null,
  checkin: null,
  in_class: { submitted: 1, held: 2, rate: 0.5 },
  quiz: { quiz_number: 3, committed: 4, required: 5 },
};

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue({ scope: "ps" });
  canActMock.mockReset().mockResolvedValue(true);
  mintAccountMock.mockReset().mockResolvedValue({ id: "s9", handle: "S-ABC234", code: "ABCD2345EFGH" });
  addAccountMock.mockReset().mockResolvedValue({ id: "s9", code: "ABCD2345" });
  updateAccountMock.mockReset().mockResolvedValue(undefined);
  revealCodeMock.mockReset().mockResolvedValue("ABCD2345");
  remintCodeMock.mockReset().mockResolvedValue("WXYZ6789");
  importCsvMock
    .mockReset()
    .mockResolvedValue({ added: 1, updated: 2, flagged_absent: 0, skipped: [], codes_minted: 1 });
  setEnrollmentMock.mockReset().mockResolvedValue(undefined);
  codesByAccountMock.mockReset().mockResolvedValue(new Map([["s1", "ABCD2345"]]));
  assembleMock.mockReset().mockResolvedValue({ sections: [], rows: [SAMPLE_ROW] });
});

describe("requireAdmin is the FIRST line of the whole family", () => {
  it("no/invalid admin cookie → 401 on every route, no lib call", async () => {
    requireAdminMock.mockImplementation(() => {
      throw new HttpError(401, "unauthorized");
    });
    const responses = await Promise.all([
      LIST(get("/api/admin/accounts")),
      ADD(jsonReq("/api/admin/accounts/account", "POST", { name: "X Y", section_id: "a" })),
      EDIT(jsonReq("/api/admin/accounts/account", "PATCH", { id: "s1", name: "X Y" })),
      REVEAL(jsonReq("/api/admin/accounts/code/reveal", "POST", { account_id: "s1" })),
      REMINT(jsonReq("/api/admin/accounts/code/remint", "POST", { account_id: "s1" })),
      IMPORT(jsonReq("/api/admin/accounts/import", "POST", { section_id: "a", csv: "x" })),
      EXPORT(get("/api/admin/accounts/export")),
      ENROLLMENT(
        jsonReq("/api/admin/enrollment", "POST", { section_id: "a", enrollment_open: false })
      ),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(401);
    }
    expect(assembleMock).not.toHaveBeenCalled();
    expect(addAccountMock).not.toHaveBeenCalled();
    expect(updateAccountMock).not.toHaveBeenCalled();
    expect(revealCodeMock).not.toHaveBeenCalled();
    expect(remintCodeMock).not.toHaveBeenCalled();
    expect(importCsvMock).not.toHaveBeenCalled();
    expect(setEnrollmentMock).not.toHaveBeenCalled();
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
    // T3: not just the value — a raw `code` FIELD must never exist in the
    // list payload (reveal / re-mint / export are the only code-bearing paths).
    expect("code" in body.rows[0]).toBe(false);
  });
});

describe("POST/PATCH /api/admin/accounts/account", () => {
  it("EMERGENCY add mints a pseudonymous account (section only, NO identity) + returns code/handle once", async () => {
    const r = await ADD(
      jsonReq("/api/admin/accounts/account", "POST", {
        // identity fields are ignored — the app is pseudonymous
        name: "New Kid",
        email: "kid@usc.edu",
        section_id: "mon_wed",
      })
    );
    expect(r.status).toBe(200);
    expect(canActMock).toHaveBeenCalledWith("ps", "mon_wed");
    // Only the section reaches the mint path — never name/email/github.
    expect(mintAccountMock).toHaveBeenCalledWith({ section_id: "mon_wed" });
    const body = await r.json();
    expect(body.code).toBe("ABCD2345EFGH");
    expect(body.handle).toBe("S-ABC234");
  });

  it("add refuses an out-of-scope section (403) before minting", async () => {
    canActMock.mockResolvedValue(false);
    const r = await ADD(
      jsonReq("/api/admin/accounts/account", "POST", { section_id: "other" })
    );
    expect(r.status).toBe(403);
    expect(mintAccountMock).not.toHaveBeenCalled();
  });

  it("PATCH forwards ONLY a section move (identity edits no longer exist)", async () => {
    const r = await EDIT(
      jsonReq("/api/admin/accounts/account", "PATCH", {
        id: "s1",
        section_id: "ya_a",
        github_username: "new-gh", // ignored — never forwarded
      })
    );
    expect(r.status).toBe(200);
    expect(updateAccountMock).toHaveBeenCalledWith("ps", "s1", { section_id: "ya_a" });
  });

  it("scope rejections on a section move surface as their codes", async () => {
    updateAccountMock.mockRejectedValueOnce(new HttpError(403, "forbidden"));
    const r = await EDIT(
      jsonReq("/api/admin/accounts/account", "PATCH", { id: "sX", section_id: "ya_a" })
    );
    expect(r.status).toBe(403);
  });

  it("PATCH without an id → 400, no lib call", async () => {
    const r = await EDIT(jsonReq("/api/admin/accounts/account", "PATCH", { name: "A B" }));
    expect(r.status).toBe(400);
    expect(updateAccountMock).not.toHaveBeenCalled();
  });
});

describe("code reveal + re-mint", () => {
  it("reveal forwards scope and returns the raw code", async () => {
    const r = await REVEAL(jsonReq("/api/admin/accounts/code/reveal", "POST", { account_id: "s1" }));
    expect(r.status).toBe(200);
    expect(revealCodeMock).toHaveBeenCalledWith("ps", "s1");
    expect((await r.json()).code).toBe("ABCD2345");
  });

  it("re-mint returns the FRESH code (old one is dead)", async () => {
    const r = await REMINT(jsonReq("/api/admin/accounts/code/remint", "POST", { account_id: "s1" }));
    expect(r.status).toBe(200);
    expect(remintCodeMock).toHaveBeenCalledWith("ps", "s1");
    expect((await r.json()).code).toBe("WXYZ6789");
  });

  it("out-of-scope student → 403 from the lib guard", async () => {
    remintCodeMock.mockRejectedValue(new HttpError(403, "forbidden"));
    const r = await REMINT(jsonReq("/api/admin/accounts/code/remint", "POST", { account_id: "sX" }));
    expect(r.status).toBe(403);
  });

  it("missing account_id → 400, no lib call", async () => {
    const r = await REVEAL(jsonReq("/api/admin/accounts/code/reveal", "POST", {}));
    expect(r.status).toBe(400);
    expect(revealCodeMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/accounts/import", () => {
  it("forwards scope + section + csv and returns the report", async () => {
    const r = await IMPORT(
      jsonReq("/api/admin/accounts/import", "POST", {
        section_id: "mon_wed",
        csv: "name,email\nAda,ada@usc.edu",
      })
    );
    expect(r.status).toBe(200);
    expect(importCsvMock).toHaveBeenCalledWith("ps", "mon_wed", "name,email\nAda,ada@usc.edu");
    const body = await r.json();
    expect(body.added).toBe(1);
    expect(body.updated).toBe(2);
  });

  it("out-of-scope section → 403; missing csv → 400", async () => {
    importCsvMock.mockRejectedValue(new HttpError(403, "forbidden"));
    let r = await IMPORT(
      jsonReq("/api/admin/accounts/import", "POST", { section_id: "ya_a", csv: "x,y\n1,2" })
    );
    expect(r.status).toBe(403);

    r = await IMPORT(jsonReq("/api/admin/accounts/import", "POST", { section_id: "mon_wed" }));
    expect(r.status).toBe(400);
  });
});

describe("GET /api/admin/accounts/export", () => {
  it("streams a CSV attachment WITH access codes", async () => {
    const r = await EXPORT(get("/api/admin/accounts/export"));
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/csv");
    expect(r.headers.get("Content-Disposition")).toContain("attachment");
    const text = await r.text();
    expect(text).toContain("access_code");
    expect(text).toContain("ABCD2345");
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

describe("POST /api/admin/enrollment — the lock toggle", () => {
  it("forwards scope + section + the new state", async () => {
    const r = await ENROLLMENT(
      jsonReq("/api/admin/enrollment", "POST", { section_id: "mon_wed", enrollment_open: false })
    );
    expect(r.status).toBe(200);
    expect(setEnrollmentMock).toHaveBeenCalledWith("ps", "mon_wed", false);
    expect(await r.json()).toEqual({
      ok: true,
      section_id: "mon_wed",
      enrollment_open: false,
    });
  });

  it("non-boolean state or missing section → 400, no write", async () => {
    let r = await ENROLLMENT(
      jsonReq("/api/admin/enrollment", "POST", { section_id: "mon_wed", enrollment_open: "no" })
    );
    expect(r.status).toBe(400);
    r = await ENROLLMENT(jsonReq("/api/admin/enrollment", "POST", { enrollment_open: true }));
    expect(r.status).toBe(400);
    expect(setEnrollmentMock).not.toHaveBeenCalled();
  });

  it("out-of-scope section → 403 (ps/ya lock only their own)", async () => {
    setEnrollmentMock.mockRejectedValue(new HttpError(403, "forbidden"));
    const r = await ENROLLMENT(
      jsonReq("/api/admin/enrollment", "POST", { section_id: "ya_a", enrollment_open: false })
    );
    expect(r.status).toBe(403);
  });
});
