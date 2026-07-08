import { describe, it, expect, vi, beforeEach } from "vitest";

// core/preview tests (2026-07-07 preview mode) over the same programmable
// fake-client pattern as identity.test.ts — every query lands in a resolver
// keyed on (table, op, filters); the live DB is never touched.

interface QueryCall {
  table: string;
  op: "select" | "update" | "delete";
  filters: Record<string, unknown>;
  values?: Record<string, unknown>;
  columns?: string;
}

interface QueryResult {
  data?: unknown;
  error?: { message: string } | null;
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
    select(cols?: string) {
      if (call.op === "select") call.columns = cols;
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
    maybeSingle: async () => resolve(),
    single: async () => resolve(),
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
  getPreviewStudent,
  configurePreview,
  resetPreviewAttempt,
  isPreviewOwner,
  PREVIEW_OWNERS,
} from "./preview";
import { INSTRUCTOR_IDS } from "./instructors";

const PS_ROW = {
  id: "stu-prev-ps",
  name: "Peng (preview)",
  preview_owner: "ps",
  section_id: "mon_wed",
  pinned_module_id: "m-pin",
  sections: { label: "Peng — Mon/Wed 12:30pm", current_module_id: "m3" },
};

beforeEach(() => {
  calls.length = 0;
  resolver = () => ({ data: null, error: null });
});

describe("isPreviewOwner", () => {
  it("accepts exactly 'ps' and 'ya'", () => {
    expect(isPreviewOwner("ps")).toBe(true);
    expect(isPreviewOwner("ya")).toBe(true);
    for (const bad of ["all", "", "PS", null, undefined, 1]) {
      expect(isPreviewOwner(bad)).toBe(false);
    }
  });

  it("preview owners are DERIVED from core/instructors (one preview row per id)", () => {
    expect(PREVIEW_OWNERS).toEqual(INSTRUCTOR_IDS);
    for (const id of INSTRUCTOR_IDS) expect(isPreviewOwner(id)).toBe(true);
  });
});

describe("getPreviewStudent", () => {
  it("looks up by preview_owner (the unambiguous scope→row key) and maps the join", async () => {
    resolver = (call) => {
      expect(call.table).toBe("students");
      expect(call.filters.preview_owner).toBe("ps");
      return { data: PS_ROW };
    };
    const s = await getPreviewStudent("ps");
    expect(s).toEqual({
      student_id: "stu-prev-ps",
      name: "Peng (preview)",
      preview_owner: "ps",
      section_id: "mon_wed",
      pinned_module_id: "m-pin",
      section_label: "Peng — Mon/Wed 12:30pm",
      section_module_id: "m3",
    });
  });

  it("a missing preview row is a 500 (broken deployment), not a silent null", async () => {
    resolver = () => ({ data: null });
    await expect(getPreviewStudent("ya")).rejects.toMatchObject({
      status: 500,
      code: "preview_student_missing",
    });
  });
});

describe("configurePreview", () => {
  it("validates a non-null target section EXISTS, then sets section + pin keyed on preview_owner", async () => {
    resolver = (call) => {
      if (call.table === "sections") {
        expect(call.filters.id).toBe("ya_a");
        return { data: { id: "ya_a" } };
      }
      if (call.table === "students" && call.op === "update") {
        // ANY existing section is allowed (deliberately no scope restriction) —
        // here ps previews ya's section.
        expect(call.filters.preview_owner).toBe("ps");
        expect(call.values).toEqual({ section_id: "ya_a", pinned_module_id: "m7" });
        return { data: { id: "stu-prev-ps" } };
      }
      if (call.table === "students" && call.op === "select") {
        return { data: { ...PS_ROW, section_id: "ya_a", pinned_module_id: "m7" } };
      }
      return { data: null };
    };
    const s = await configurePreview("ps", { section_id: "ya_a", module_id: "m7" });
    expect(s.section_id).toBe("ya_a");
    expect(s.pinned_module_id).toBe("m7");
  });

  it("rejects an unknown section with bad_section and never writes", async () => {
    resolver = (call) => {
      if (call.table === "sections") return { data: null };
      throw new Error(`unexpected query: ${call.table}/${call.op}`);
    };
    await expect(
      configurePreview("ps", { section_id: "nope", module_id: null })
    ).rejects.toMatchObject({ status: 400, code: "bad_section" });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("null section ('no section') skips validation; null module clears the pin", async () => {
    resolver = (call) => {
      if (call.table === "students" && call.op === "update") {
        expect(call.values).toEqual({ section_id: null, pinned_module_id: null });
        return { data: { id: "stu-prev-ps" } };
      }
      if (call.table === "students" && call.op === "select") {
        return {
          data: { ...PS_ROW, section_id: null, pinned_module_id: null, sections: null },
        };
      }
      return { data: null };
    };
    const s = await configurePreview("ps", { section_id: null, module_id: null });
    expect(s.section_id).toBeNull();
    expect(s.pinned_module_id).toBeNull();
    expect(s.section_label).toBeNull();
    // No sections query happened (only students update + re-read).
    expect(calls.every((c) => c.table === "students")).toBe(true);
  });

  it("an update that matches no row is preview_student_missing (500)", async () => {
    resolver = (call) => {
      if (call.table === "students" && call.op === "update") return { data: null };
      return { data: null };
    };
    await expect(
      configurePreview("ya", { section_id: null, module_id: null })
    ).rejects.toMatchObject({ status: 500, code: "preview_student_missing" });
  });
});

describe("resetPreviewAttempt", () => {
  it("deletes ONLY the preview student's attempt for that module (both filters present)", async () => {
    resolver = (call) => {
      if (call.table === "students") return { data: PS_ROW };
      if (call.table === "attempts") {
        expect(call.op).toBe("delete");
        expect(call.filters).toEqual({ student_id: "stu-prev-ps", module_id: "m7" });
        return { data: null };
      }
      return { data: null };
    };
    await resetPreviewAttempt("ps", "m7");
    const del = calls.find((c) => c.op === "delete");
    expect(del?.table).toBe("attempts");
    // The delete is keyed on the PREVIEW student's id — a real student's
    // attempt on the same module can never match.
    expect(del?.filters.student_id).toBe("stu-prev-ps");
    expect(del?.filters.module_id).toBe("m7");
  });
});
