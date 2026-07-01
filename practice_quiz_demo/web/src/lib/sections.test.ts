import { describe, it, expect } from "vitest";
import { isInScope, sectionsInScope } from "./sections";

// Admin scope model (plan §2.2/§3.2/D2): 'all' (super-admin) sees/writes every
// section; a scoped instructor sees their own sections PLUS the shared bucket
// (instructor_id IS NULL, e.g. debug), and nothing of the other instructor.

const ps = { id: "mon_wed", instructor_id: "ps" };
const ya = { id: "ya_a", instructor_id: "ya" };
const shared = { id: "debug", instructor_id: null };

describe("isInScope (visibility + write predicate)", () => {
  it("super-admin ('all') passes for every section", () => {
    expect(isInScope("all", ps)).toBe(true);
    expect(isInScope("all", ya)).toBe(true);
    expect(isInScope("all", shared)).toBe(true);
  });

  it("a scoped instructor passes their own sections", () => {
    expect(isInScope("ya", ya)).toBe(true);
    expect(isInScope("ps", ps)).toBe(true);
  });

  it("ya REJECTS a ps section (and vice versa)", () => {
    expect(isInScope("ya", ps)).toBe(false);
    expect(isInScope("ps", ya)).toBe(false);
  });

  it("a scoped instructor always sees the shared NULL bucket", () => {
    expect(isInScope("ya", shared)).toBe(true);
    expect(isInScope("ps", shared)).toBe(true);
  });
});

describe("sectionsInScope (filter)", () => {
  const all = [ps, ya, shared];

  it("super-admin gets everything", () => {
    expect(sectionsInScope("all", all)).toEqual(all);
  });

  it("ya gets her sections + shared, never ps's", () => {
    expect(sectionsInScope("ya", all)).toEqual([ya, shared]);
  });

  it("ps gets his sections + shared, never ya's", () => {
    expect(sectionsInScope("ps", all)).toEqual([ps, shared]);
  });
});
