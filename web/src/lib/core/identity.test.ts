import { describe, it, expect, vi, beforeEach } from "vitest";
import fixtures from "./fixtures/identifier-fixtures.json";

// ---------------------------------------------------------------------------
// Fake supabase client. Tests NEVER touch the live DB — every query lands in a
// programmable resolver keyed on (table, op, filters). Only the builder methods
// identity.ts actually uses are implemented.
// ---------------------------------------------------------------------------

interface QueryCall {
  table: string;
  op: "select" | "insert" | "update" | "delete";
  filters: Record<string, unknown>;
  isNull: string[];
  values?: Record<string, unknown>;
  columns?: string;
}

interface QueryResult {
  data?: unknown;
  error?: { message: string; code?: string; details?: string } | null;
}

let resolver: (call: QueryCall) => QueryResult;
const calls: QueryCall[] = [];

function makeBuilder(table: string) {
  const call: QueryCall = { table, op: "select", filters: {}, isNull: [] };
  const resolve = () => {
    calls.push(call);
    return { data: null, error: null, ...resolver(call) };
  };
  const b = {
    select(cols: string) {
      call.columns = cols;
      return b;
    },
    insert(values: Record<string, unknown>) {
      call.op = "insert";
      call.values = values;
      return b;
    },
    update(values: Record<string, unknown>) {
      call.op = "update";
      call.values = values;
      return b;
    },
    delete() {
      call.op = "delete";
      return b;
    },
    eq(k: string, v: unknown) {
      call.filters[k] = v;
      return b;
    },
    is(k: string, _v: unknown) {
      call.isNull.push(k);
      return b;
    },
    maybeSingle: async () => resolve(),
    single: async () => resolve(),
    // Awaiting the builder directly (insert/update without .select()).
    then(onF: (v: QueryResult) => unknown, onR?: (e: unknown) => unknown) {
      return Promise.resolve(resolve()).then(onF, onR);
    },
  };
  return b;
}

vi.mock("../db", () => ({
  getServiceClient: () => ({ from: (table: string) => makeBuilder(table) }),
}));

import {
  CODE_ALPHABET,
  CODE_LENGTH,
  HANDLE_PREFIX,
  HANDLE_BODY_LENGTH,
  generateCode,
  generateHandle,
  classifyIdentifierInput,
  formatCodeForDisplay,
  resolveAccountByCode,
  resolveAccountById,
  getCodeById,
  mintAccount,
  markFirstLogin,
} from "./identity";

beforeEach(() => {
  calls.length = 0;
  resolver = () => ({ data: null, error: null });
});

// ---------------------------------------------------------------------------
// classifyIdentifierInput — driven by the SHARED cross-language fixture so the
// TS and Python (scripts/mint_accounts.py) implementations cannot drift. The
// vectors ARE the contract.
// ---------------------------------------------------------------------------

describe("classifyIdentifierInput (fixture vectors)", () => {
  it("agrees with the fixture constants", () => {
    expect(CODE_ALPHABET).toBe(fixtures.alphabet);
    expect(CODE_LENGTH).toBe(fixtures.code_length);
    expect(HANDLE_PREFIX).toBe(fixtures.handle_prefix);
    expect(HANDLE_BODY_LENGTH).toBe(fixtures.handle_body_length);
  });

  for (const vec of fixtures.classify_vectors) {
    it(`classifies ${JSON.stringify(vec.input)} → ${vec.kind}`, () => {
      const result = classifyIdentifierInput(vec.input);
      expect(result.kind).toBe(vec.kind);
      if (vec.kind === "code" || vec.kind === "handle") {
        expect(result).toEqual({ kind: vec.kind, value: vec.value });
      } else if (vec.kind === "invalid_chars") {
        expect(result).toEqual({ kind: "invalid_chars", bad_chars: vec.bad_chars });
      } else {
        expect(result).toEqual({ kind: "wrong_shape" });
      }
    });
  }
});

// ---------------------------------------------------------------------------
// Generators + display.
// ---------------------------------------------------------------------------

describe("generateCode / generateHandle", () => {
  const CODE_RE = /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$/;
  const HANDLE_RE = /^S-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/;

  it("mints 12-char codes and S- handles from the unambiguous alphabet", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateCode()).toMatch(CODE_RE);
      expect(generateHandle()).toMatch(HANDLE_RE);
    }
  });

  it("every generated handle passes its own classifier as a handle", () => {
    for (let i = 0; i < 20; i++) {
      const h = generateHandle();
      const c = classifyIdentifierInput(h);
      expect(c.kind).toBe("handle");
      if (c.kind === "handle") expect(c.value).toBe(h);
    }
  });
});

describe("formatCodeForDisplay", () => {
  it("groups a 12-char code as XXXX-XXXX-XXXX", () => {
    expect(formatCodeForDisplay("ABCDEFGHJKMN")).toBe("ABCD-EFGH-JKMN");
    expect(formatCodeForDisplay("abcd-efgh-jkmn")).toBe("ABCD-EFGH-JKMN");
  });
});

// ---------------------------------------------------------------------------
// resolveAccountByCode / resolveAccountById → the AccountIdentity (handle +
// instructor_note + is_preview; NEVER name/email/github).
// ---------------------------------------------------------------------------

const JOIN_ROW = {
  id: "ac1",
  accounts: {
    id: "st1",
    handle: "S-K4M7X2",
    section_id: "mon_wed",
    pinned_module_id: null,
    preview_owner: null,
    instructor_note: "See me at office hours.",
    sections: { current_module_id: "m3" },
  },
};

describe("resolveAccountByCode", () => {
  it("trims + uppercases the code and maps the join to a handle identity", async () => {
    resolver = (call) => {
      expect(call.table).toBe("access_codes");
      expect(call.filters.code).toBe("ABCDEFGHJKMN");
      return { data: JOIN_ROW };
    };
    const identity = await resolveAccountByCode("  abcdefghjkmn ");
    expect(identity).toEqual({
      access_code_id: "ac1",
      account_id: "st1",
      handle: "S-K4M7X2",
      section_id: "mon_wed",
      active_module_id: "m3",
      instructor_note: "See me at office hours.",
      is_preview: false,
    });
    // No identity fields ever appear on the object.
    expect(identity && "name" in identity).toBe(false);
    expect(identity && "email" in identity).toBe(false);
  });

  it("the quiz pin wins over the section's current module", async () => {
    resolver = () => ({
      data: {
        ...JOIN_ROW,
        accounts: { ...JOIN_ROW.accounts, pinned_module_id: "m-pin" },
      },
    });
    const identity = await resolveAccountByCode("ABCDEFGHJKMN");
    expect(identity?.active_module_id).toBe("m-pin");
  });

  it("carries is_preview=true for a preview account (preview_owner set)", async () => {
    resolver = () => ({
      data: {
        ...JOIN_ROW,
        accounts: { ...JOIN_ROW.accounts, handle: "S-PREVWP", preview_owner: "ps" },
      },
    });
    const identity = await resolveAccountByCode("ABCDEFGHJKMN");
    expect(identity?.is_preview).toBe(true);
    expect(identity?.handle).toBe("S-PREVWP");
  });

  it("returns null for an unknown or empty code", async () => {
    resolver = () => ({ data: null });
    expect(await resolveAccountByCode("NOPE99999999")).toBeNull();
    expect(await resolveAccountByCode("   ")).toBeNull();
  });
});

describe("resolveAccountById (session resolver)", () => {
  it("keys the lookup by access_codes.id and maps to the handle identity", async () => {
    resolver = (call) => {
      expect(call.table).toBe("access_codes");
      expect(call.filters.id).toBe("ac-123");
      return { data: { ...JOIN_ROW, id: "ac-123" } };
    };
    const identity = await resolveAccountById("ac-123");
    expect(identity?.access_code_id).toBe("ac-123");
    expect(identity?.handle).toBe("S-K4M7X2");
    expect(identity?.instructor_note).toBe("See me at office hours.");
  });

  it("returns null (no DB call) for a blank id", async () => {
    expect(await resolveAccountById("   ")).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// mintAccount — the ONE in-app creation path (random handle, code mint, retry).
// ---------------------------------------------------------------------------

describe("mintAccount", () => {
  it("inserts an account (handle + section_id, no identity) and mints a code", async () => {
    resolver = (call) => {
      if (call.table === "accounts" && call.op === "insert") {
        expect(call.values?.section_id).toBe("mon_wed");
        expect(typeof call.values?.handle).toBe("string");
        expect(call.values?.handle).toMatch(/^S-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
        // No identity fields are ever inserted.
        expect("name" in (call.values ?? {})).toBe(false);
        expect("email" in (call.values ?? {})).toBe(false);
        return { data: { id: "st-new", handle: call.values?.handle } };
      }
      if (call.table === "access_codes" && call.op === "select") return { data: null };
      if (call.table === "access_codes" && call.op === "insert") {
        return { data: { id: "ac-new", code: call.values?.code } };
      }
      return { data: null };
    };
    const out = await mintAccount({ section_id: "mon_wed" });
    expect(out.id).toBe("st-new");
    expect(out.handle).toMatch(/^S-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
    expect(out.code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$/);
  });

  it("retries on a duplicate-handle unique violation", async () => {
    let inserts = 0;
    resolver = (call) => {
      if (call.table === "accounts" && call.op === "insert") {
        inserts += 1;
        if (inserts === 1) {
          return { data: null, error: { message: "duplicate key value", code: "23505" } };
        }
        return { data: { id: "st2", handle: call.values?.handle } };
      }
      if (call.table === "access_codes" && call.op === "select") return { data: null };
      if (call.table === "access_codes" && call.op === "insert") {
        return { data: { id: "ac2", code: call.values?.code } };
      }
      return { data: null };
    };
    const out = await mintAccount({ section_id: null });
    expect(inserts).toBe(2);
    expect(out.id).toBe("st2");
  });
});

// ---------------------------------------------------------------------------
// markFirstLogin — set once (guarded by is-null), never on the blank id.
// ---------------------------------------------------------------------------

describe("markFirstLogin", () => {
  it("updates accounts.first_login_on for the id, gated on first_login_on IS NULL", async () => {
    resolver = () => ({ data: null, error: null });
    await markFirstLogin("st-1");
    const update = calls.find((c) => c.table === "accounts" && c.op === "update");
    expect(update).toBeTruthy();
    expect(update!.filters.id).toBe("st-1");
    // The IS NULL guard is what makes it a no-op on a second login.
    expect(update!.isNull).toContain("first_login_on");
    expect(String(update!.values?.first_login_on)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("no query for a blank id", async () => {
    await markFirstLogin("   ");
    expect(calls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// getCodeById — the sanctioned own-code read.
// ---------------------------------------------------------------------------

describe("getCodeById", () => {
  it("returns the raw code for an id, null when unknown or blank", async () => {
    resolver = (call) => {
      expect(call.table).toBe("access_codes");
      return call.filters.id === "ac1" ? { data: { code: "ABCDEFGHJKMN" } } : { data: null };
    };
    expect(await getCodeById("ac1")).toBe("ABCDEFGHJKMN");
    expect(await getCodeById("nope")).toBeNull();
    expect(await getCodeById("   ")).toBeNull();
  });
});
