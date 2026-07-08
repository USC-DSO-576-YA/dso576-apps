import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Fake supabase client. Tests NEVER touch the live DB — every query lands in a
// programmable resolver keyed on (table, op, filters). Only the builder methods
// identity.ts actually uses are implemented.
// ---------------------------------------------------------------------------

interface QueryCall {
  table: string;
  op: "select" | "insert";
  filters: Record<string, unknown>;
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
  const call: QueryCall = { table, op: "select", filters: {} };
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
    eq(k: string, v: unknown) {
      call.filters[k] = v;
      return b;
    },
    or() {
      return b;
    },
    order() {
      return b;
    },
    maybeSingle: async () => resolve(),
    single: async () => resolve(),
    // Awaiting the builder directly (insert without .select()).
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
  uscId,
  normalizeEmail,
  normalizeGithub,
  GH_RE,
  generateCode,
  signupStudent,
  resolveStudentByCode,
  resolveStudentById,
  resolveStudentByEmailGithub,
  getCodeById,
} from "./identity";

beforeEach(() => {
  calls.length = 0;
  resolver = () => ({ data: null, error: null });
});

// ---------------------------------------------------------------------------
// Pure helpers.
// ---------------------------------------------------------------------------

describe("uscId (ported from course_website github.ts)", () => {
  it("lowercases the email local part and collapses non-alphanumerics", () => {
    expect(uscId("John.Doe@usc.edu")).toBe("john-doe");
    expect(uscId("PENG@usc.edu")).toBe("peng");
    expect(uscId("a_b.c@usc.edu")).toBe("a-b-c");
  });

  it("collapses runs and trims leading/trailing hyphens", () => {
    expect(uscId("j..__doe@usc.edu")).toBe("j-doe");
    expect(uscId("-x-@usc.edu")).toBe("x");
  });

  it("returns empty for a degenerate local part", () => {
    expect(uscId("@usc.edu")).toBe("");
    expect(uscId("")).toBe("");
  });
});

describe("normalization helpers", () => {
  it("normalizeEmail lowercases + trims", () => {
    expect(normalizeEmail("  John.Doe@USC.edu ")).toBe("john.doe@usc.edu");
  });

  it("normalizeGithub trims and strips a leading @", () => {
    expect(normalizeGithub(" @OctoCat ")).toBe("OctoCat");
    expect(normalizeGithub("octocat")).toBe("octocat");
  });

  it("normalizeGithub extracts the username from a pasted profile URL", () => {
    expect(normalizeGithub("https://github.com/octocat")).toBe("octocat");
    expect(normalizeGithub("https://github.com/OctoCat/")).toBe("OctoCat");
    expect(normalizeGithub("https://github.com/octocat?tab=repositories")).toBe("octocat");
    expect(normalizeGithub("https://github.com/octocat/my-repo")).toBe("octocat");
    expect(normalizeGithub("http://www.github.com/octocat")).toBe("octocat");
    expect(normalizeGithub("github.com/octocat")).toBe("octocat");
    expect(normalizeGithub(" https://github.com/@octocat ")).toBe("octocat");
  });

  it("normalizeGithub leaves non-URL garbage for GH_RE to reject", () => {
    // An email or a bare URL shell passes through and then FAILS validation —
    // the student gets bad_github, never a mangled username.
    expect(GH_RE.test(normalizeGithub("jtrojan@usc.edu"))).toBe(false);
    expect(GH_RE.test(normalizeGithub("https://github.com/"))).toBe(false);
    expect(GH_RE.test(normalizeGithub("https://gitlab.com/octocat"))).toBe(false);
    // …while a clean paste stays valid.
    expect(GH_RE.test(normalizeGithub("https://github.com/octocat"))).toBe(true);
  });

  it("GH_RE enforces GitHub's username format", () => {
    for (const ok of ["octocat", "a", "a-b", "A1-B2-c3", "x".repeat(39)]) {
      expect(GH_RE.test(ok)).toBe(true);
    }
    for (const bad of ["-a", "a-", "a--b", "x".repeat(40), "a b", "", "a_b"]) {
      expect(GH_RE.test(bad)).toBe(false);
    }
  });
});

describe("generateCode", () => {
  it("mints 8 chars from the unambiguous alphabet", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateCode()).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
    }
  });
});

// ---------------------------------------------------------------------------
// resolveStudentByCode.
// ---------------------------------------------------------------------------

describe("resolveStudentByCode", () => {
  it("trims + uppercases the code and maps the join to an identity", async () => {
    resolver = (call) => {
      expect(call.table).toBe("access_codes");
      expect(call.filters.code).toBe("WFG5DBNF");
      return {
        data: {
          id: "ac1",
          students: {
            id: "st1",
            name: "Jo Doe",
            email: "jo@usc.edu",
            section_id: "mon_wed",
            pinned_module_id: null,
            sections: { current_module_id: "m3" },
          },
        },
      };
    };
    const identity = await resolveStudentByCode("  wfg5dbnf ");
    expect(identity).toEqual({
      access_code_id: "ac1",
      student_id: "st1",
      name: "Jo Doe",
      email: "jo@usc.edu",
      section_id: "mon_wed",
      active_module_id: "m3",
      is_preview: false,
    });
  });

  it("the quiz pin wins over the section's current module", async () => {
    resolver = () => ({
      data: {
        id: "ac1",
        students: {
          id: "st1",
          name: "Pinned",
          email: null,
          section_id: "mon_wed",
          pinned_module_id: "m-pin",
          sections: { current_module_id: "m3" },
        },
      },
    });
    const identity = await resolveStudentByCode("AAAA2222");
    expect(identity?.active_module_id).toBe("m-pin");
    expect(identity?.email).toBeNull();
  });

  it("carries is_preview=true for a preview student (preview_owner set)", async () => {
    resolver = () => ({
      data: {
        id: "ac-prev",
        students: {
          id: "st-prev",
          name: "Peng (preview)",
          email: null,
          section_id: "mon_wed",
          pinned_module_id: null,
          preview_owner: "ps",
          sections: { current_module_id: "m3" },
        },
      },
    });
    const identity = await resolveStudentByCode("AAAA2222");
    expect(identity?.is_preview).toBe(true);
    expect(identity?.active_module_id).toBe("m3");
  });

  it("returns null for an unknown or empty code", async () => {
    resolver = () => ({ data: null });
    expect(await resolveStudentByCode("NOPE9999")).toBeNull();
    expect(await resolveStudentByCode("   ")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// resolveStudentByEmailGithub — normalization, exact match, roster lock.
// ---------------------------------------------------------------------------

const OPEN_STUDENT = {
  id: "st1",
  name: "Jo Doe",
  email: "jo.doe@usc.edu",
  section_id: "mon_wed",
  github_username: "OctoCat",
  pinned_module_id: null,
  sections: { enrollment_open: true, current_module_id: "m3" },
};

function emailGithubResolver(student: unknown, codeRow: unknown = { id: "ac1", code: "WFG5DBNF" }) {
  return (call: QueryCall): QueryResult => {
    if (call.table === "students") return { data: student };
    if (call.table === "access_codes" && call.op === "select") return { data: codeRow };
    return { data: null };
  };
}

describe("resolveStudentByEmailGithub", () => {
  it("normalizes the email (lowercase+trim) and the github handle (@-strip), matches case-insensitively", async () => {
    resolver = (call) => {
      if (call.table === "students") {
        expect(call.filters.email).toBe("jo.doe@usc.edu"); // normalized before query
        return { data: OPEN_STUDENT };
      }
      return { data: { id: "ac1", code: "WFG5DBNF" } };
    };
    const result = await resolveStudentByEmailGithub("  Jo.Doe@USC.edu ", "@octocat");
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.identity).toEqual({
        access_code_id: "ac1",
        student_id: "st1",
        name: "Jo Doe",
        email: "jo.doe@usc.edu",
        section_id: "mon_wed",
        active_module_id: "m3",
        is_preview: false,
      });
    }
  });

  it("NEVER matches a preview student (assert on top of their NULL email)", async () => {
    // Even if a preview row somehow matched the email query, the guard answers
    // not_found before the phase gate or the GitHub half can run.
    resolver = emailGithubResolver({ ...OPEN_STUDENT, preview_owner: "ps" });
    const result = await resolveStudentByEmailGithub("jo.doe@usc.edu", "octocat");
    expect(result.status).toBe("not_found");
    // No code row was minted for the preview student on this path.
    expect(calls.some((c) => c.table === "access_codes")).toBe(false);
  });

  it("requires an EXACT (normalized) github match — near misses are not_found", async () => {
    resolver = emailGithubResolver(OPEN_STUDENT);
    expect((await resolveStudentByEmailGithub("jo.doe@usc.edu", "octocat2")).status).toBe("not_found");
    expect((await resolveStudentByEmailGithub("jo.doe@usc.edu", "octoca")).status).toBe("not_found");
  });

  it("a student with NO linked github never matches", async () => {
    resolver = emailGithubResolver({ ...OPEN_STUDENT, github_username: null });
    expect((await resolveStudentByEmailGithub("jo.doe@usc.edu", "octocat")).status).toBe("not_found");
  });

  it("unknown email or empty inputs are not_found (and empty inputs never query)", async () => {
    resolver = () => ({ data: null });
    expect((await resolveStudentByEmailGithub("who@usc.edu", "octocat")).status).toBe("not_found");
    calls.length = 0;
    expect((await resolveStudentByEmailGithub("", "octocat")).status).toBe("not_found");
    expect((await resolveStudentByEmailGithub("jo.doe@usc.edu", "  ")).status).toBe("not_found");
    expect(calls).toHaveLength(0);
  });

  it("returns roster_locked once the section's enrollment_open = false", async () => {
    resolver = emailGithubResolver({
      ...OPEN_STUDENT,
      sections: { enrollment_open: false, current_module_id: "m3" },
    });
    const result = await resolveStudentByEmailGithub("jo.doe@usc.edu", "octocat");
    expect(result.status).toBe("roster_locked");
  });

  it("returns roster_locked for a student with no section (nothing open)", async () => {
    resolver = emailGithubResolver({ ...OPEN_STUDENT, section_id: null, sections: null });
    const result = await resolveStudentByEmailGithub("jo.doe@usc.edu", "octocat");
    expect(result.status).toBe("roster_locked");
  });

  it("the lock wins even when the github would NOT have matched (a locked roster never confirms a pair)", async () => {
    resolver = emailGithubResolver({
      ...OPEN_STUDENT,
      github_username: "SomeoneElse",
      sections: { enrollment_open: false, current_module_id: null },
    });
    const result = await resolveStudentByEmailGithub("jo.doe@usc.edu", "octocat");
    expect(result.status).toBe("roster_locked");
  });
});

// ---------------------------------------------------------------------------
// signupStudent — THE one signup fn.
// ---------------------------------------------------------------------------

const OPEN_SECTION = {
  id: "mon_wed",
  enrollment_open: true,
  current_module_id: "m3",
  is_real: true,
};

const GOOD_INPUT = {
  name: "Jo Doe",
  email: "Jo.Doe@USC.edu",
  section_id: "mon_wed",
  github_username: "@OctoCat",
};

describe("signupStudent", () => {
  it("REJECTS an already-registered email (no silent relink — plan §3)", async () => {
    resolver = (call) => {
      if (call.table === "sections") return { data: OPEN_SECTION };
      if (call.table === "students" && call.op === "select") return { data: { id: "st-existing" } };
      throw new Error(`unexpected query: ${call.table}/${call.op}`);
    };
    const result = await signupStudent(GOOD_INPUT);
    expect(result).toEqual({ ok: false, error: "email_exists" });
    // Crucially: no insert ever happened.
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("creates the student + mints a code on the happy path (normalized values stored)", async () => {
    resolver = (call) => {
      if (call.table === "sections") return { data: OPEN_SECTION };
      if (call.table === "students" && call.op === "select") return { data: null };
      if (call.table === "students" && call.op === "insert") {
        expect(call.values).toMatchObject({
          name: "Jo Doe",
          email: "jo.doe@usc.edu", // normalized
          section_id: "mon_wed",
          github_username: "OctoCat", // @ stripped
        });
        return {
          data: { id: "st-new", name: "Jo Doe", email: "jo.doe@usc.edu", section_id: "mon_wed" },
        };
      }
      if (call.table === "access_codes" && call.op === "select") return { data: null };
      if (call.table === "access_codes" && call.op === "insert") {
        return { data: { id: "ac-new", code: call.values?.code } };
      }
      return { data: null };
    };
    const result = await signupStudent(GOOD_INPUT);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
      expect(result.identity).toEqual({
        access_code_id: "ac-new",
        student_id: "st-new",
        name: "Jo Doe",
        email: "jo.doe@usc.edu",
        section_id: "mon_wed",
        active_module_id: "m3",
        is_preview: false, // signup can never create a preview student
      });
    }
  });

  it("validates inputs before touching the roster", async () => {
    resolver = () => {
      throw new Error("no query expected for invalid input");
    };
    expect(await signupStudent({ ...GOOD_INPUT, name: "J" })).toEqual({ ok: false, error: "bad_name" });
    expect(await signupStudent({ ...GOOD_INPUT, email: "jo@gmail.com" })).toEqual({ ok: false, error: "bad_email" });
    expect(await signupStudent({ ...GOOD_INPUT, github_username: "-nope-" })).toEqual({ ok: false, error: "bad_github" });
    expect(await signupStudent({ ...GOOD_INPUT, section_id: "" })).toEqual({ ok: false, error: "bad_section" });
    expect(await signupStudent({})).toEqual({ ok: false, error: "bad_name" });
  });

  it("rejects a closed section (enrollment_closed) and unknown/debug sections (bad_section)", async () => {
    resolver = (call) => {
      if (call.table === "sections") {
        return { data: { ...OPEN_SECTION, enrollment_open: false } };
      }
      return { data: null };
    };
    expect(await signupStudent(GOOD_INPUT)).toEqual({ ok: false, error: "enrollment_closed" });

    resolver = () => ({ data: null }); // unknown section
    expect(await signupStudent(GOOD_INPUT)).toEqual({ ok: false, error: "bad_section" });

    resolver = (call) =>
      call.table === "sections" ? { data: { ...OPEN_SECTION, is_real: false } } : { data: null };
    expect(await signupStudent(GOOD_INPUT)).toEqual({ ok: false, error: "bad_section" });
  });

  it("maps a lost unique race to email_exists / github_taken", async () => {
    const withInsertError = (error: { message: string; code?: string; details?: string }) =>
      (call: QueryCall): QueryResult => {
        if (call.table === "sections") return { data: OPEN_SECTION };
        if (call.table === "students" && call.op === "select") return { data: null };
        if (call.table === "students" && call.op === "insert") return { data: null, error };
        return { data: null };
      };

    resolver = withInsertError({
      message: "duplicate key value violates unique constraint",
      code: "23505",
      details: 'Key (email)=("jo.doe@usc.edu") already exists.',
    });
    expect(await signupStudent(GOOD_INPUT)).toEqual({ ok: false, error: "email_exists" });

    resolver = withInsertError({
      message: "duplicate key value violates unique constraint students_github_idx",
      code: "23505",
    });
    expect(await signupStudent(GOOD_INPUT)).toEqual({ ok: false, error: "github_taken" });
  });
});

// ---------------------------------------------------------------------------
// getCodeById.
// ---------------------------------------------------------------------------

describe("getCodeById", () => {
  it("returns the raw code for an id, null when unknown or blank", async () => {
    resolver = (call) => {
      expect(call.table).toBe("access_codes");
      return call.filters.id === "ac1" ? { data: { code: "WFG5DBNF" } } : { data: null };
    };
    expect(await getCodeById("ac1")).toBe("WFG5DBNF");
    expect(await getCodeById("nope")).toBeNull();
    expect(await getCodeById("   ")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// resolveStudentById — the session resolver (the dso_session cookie carries
// only the access_code_id, never the raw code). Ported from the old quiz app's
// attempt.test.ts.
// ---------------------------------------------------------------------------

describe("resolveStudentById (session resolver)", () => {
  it("keys the lookup by access_codes.id and maps to the identity shape", async () => {
    resolver = (call) => {
      expect(call.table).toBe("access_codes");
      expect(call.filters.id).toBe("ac-123");
      return {
        data: {
          id: "ac-123",
          students: {
            id: "stu-9",
            name: "Ada",
            email: "ada@usc.edu",
            section_id: "mon_wed",
            pinned_module_id: null,
            sections: { current_module_id: "mod-1" },
          },
        },
      };
    };
    const identity = await resolveStudentById("ac-123");
    expect(identity).not.toBeNull();
    expect(identity!.access_code_id).toBe("ac-123");
    expect(identity!.student_id).toBe("stu-9");
    expect(identity!.section_id).toBe("mon_wed");
    expect(identity!.active_module_id).toBe("mod-1");
  });

  it("returns null for an unknown id", async () => {
    resolver = () => ({ data: null });
    expect(await resolveStudentById("nope")).toBeNull();
  });

  it("returns null (no DB call) for a blank id", async () => {
    expect(await resolveStudentById("   ")).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
