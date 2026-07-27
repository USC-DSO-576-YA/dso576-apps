import { describe, it, expect, vi, beforeEach } from "vitest";
import { updateAccount } from "./accounts";

// updateAccount's username-change repair trigger (the admin-only GitHub change
// path): an ACTUAL github_username change — not a case-only fix, not a first
// link — must call core/github.repairReposForUsernameChange with the OLD
// username after the students row is updated. DB is mocked; the repair fn is
// spied (its own behavior is covered in github.test.ts). Pure validation lives
// in roster.test.ts; scope enforcement in the roster route tests.

const state: {
  currentGithub: string | null;
  updates: Record<string, unknown>[];
} = { currentGithub: null, updates: [] };

function builder(table: string) {
  const b = {
    select: () => b,
    eq: () => b,
    maybeSingle: async () =>
      table === "accounts"
        ? { data: { github_username: state.currentGithub }, error: null }
        : { data: null, error: null },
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

const repairMock = vi.fn();
vi.mock("./github", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./github")>()),
  repairReposForUsernameChange: (...a: unknown[]) => repairMock(...a),
}));

beforeEach(() => {
  state.currentGithub = "old-name";
  state.updates = [];
  repairMock.mockReset().mockResolvedValue(undefined);
});

// scope "all" = SUPER_ADMIN: accountInScope short-circuits without the DB.
const SCOPE = "all";

describe("updateAccount → repairReposForUsernameChange", () => {
  it("an actual username change updates the row THEN repairs with the old name", async () => {
    await updateAccount(SCOPE, "stu-1", { github_username: "new-name" });
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]).toMatchObject({
      __table: "accounts",
      github_username: "new-name",
    });
    expect(repairMock).toHaveBeenCalledOnce();
    expect(repairMock).toHaveBeenCalledWith("stu-1", "old-name");
  });

  it("clearing the username also repairs (stale account loses access)", async () => {
    await updateAccount(SCOPE, "stu-1", { github_username: "" });
    expect(state.updates[0]).toMatchObject({ github_username: null });
    expect(repairMock).toHaveBeenCalledOnce();
    expect(repairMock).toHaveBeenCalledWith("stu-1", "old-name");
  });

  it("a case-only fix is NOT a change (GitHub logins are case-insensitive)", async () => {
    await updateAccount(SCOPE, "stu-1", { github_username: "Old-Name" });
    expect(state.updates).toHaveLength(1); // the row still updates…
    expect(repairMock).not.toHaveBeenCalled(); // …but nothing to repair
  });

  it("first link (no previous username) does not repair", async () => {
    state.currentGithub = null;
    await updateAccount(SCOPE, "stu-1", { github_username: "new-name" });
    expect(repairMock).not.toHaveBeenCalled();
  });

  it("a patch without github_username never looks at repos", async () => {
    await updateAccount(SCOPE, "stu-1", { name: "Ada Lovelace" });
    expect(state.updates).toHaveLength(1);
    expect(repairMock).not.toHaveBeenCalled();
  });
});
