import { describe, it, expect, vi, beforeEach } from "vitest";

// Per-instructor quiz variants (202618_module_ownership +
// 202620_prefix_module_slugs). EVERY module is owned and its slug is
// owner-prefixed; a section prefers its own instructor's variant and falls back
// to DEFAULT_CONTENT_OWNER's ("use mine if desired, but default to hers"). That
// precedence rule is the whole point, so it is tested PURELY
// (pickOwnedOverDefault) as well as through the DB reads.

const fromMock = vi.fn();
vi.mock("../db", () => ({
  getServiceClient: () => ({ from: (t: string) => fromMock(t) }),
}));

import {
  pickOwnedOverDefault,
  resolveModuleForQuiz,
  ownerForAttempt,
  ownerForSection,
} from "./ownership";
import { DEFAULT_CONTENT_OWNER } from "../core/instructors";

const psDefault = {
  id: "m-ps",
  quiz_number: 5,
  slug: "ps-quiz-05",
  label: "Quiz 5",
  instructor_id: "ps",
};
const yaOwned = {
  id: "m-ya",
  quiz_number: 5,
  slug: "ya-quiz-05",
  label: "Quiz 5 (Yeganeh)",
  instructor_id: "ya",
};

beforeEach(() => {
  fromMock.mockReset();
});

describe("pickOwnedOverDefault — the precedence rule", () => {
  it("the default owner is 'ps' (the banks authored in this repo)", () => {
    expect(DEFAULT_CONTENT_OWNER).toBe("ps");
  });

  it("prefers the instructor's OWN variant when both exist", () => {
    const hit = pickOwnedOverDefault([psDefault, yaOwned], "ya");
    expect(hit).toMatchObject({ id: "m-ya", slug: "ya-quiz-05", tier: "owned" });
  });

  it("is order-independent (default listed second)", () => {
    expect(pickOwnedOverDefault([yaOwned, psDefault], "ya")?.id).toBe("m-ya");
  });

  it("falls back to the DEFAULT owner when she has authored no variant", () => {
    const hit = pickOwnedOverDefault([psDefault], "ya");
    expect(hit).toMatchObject({ id: "m-ps", slug: "ps-quiz-05", tier: "default" });
  });

  it("the default owner's own sections read their bank as 'owned', not 'default'", () => {
    expect(pickOwnedOverDefault([psDefault], "ps")).toMatchObject({ tier: "owned" });
  });

  it("never hands one instructor another instructor's variant", () => {
    // Only ya's variant exists and there is no default row to fall back to.
    expect(pickOwnedOverDefault([yaOwned], "ps")).toBeNull();
  });

  it("returns null for an unseeded quiz number", () => {
    expect(pickOwnedOverDefault([], "ya")).toBeNull();
  });

  it("refuses to serve a row with a null/unknown owner (corrupt since 202620)", () => {
    const orphan = { ...psDefault, instructor_id: null };
    expect(pickOwnedOverDefault([orphan], "ya")).toBeNull();
    const bogus = { ...psDefault, instructor_id: "zz" };
    expect(pickOwnedOverDefault([bogus], "ya")).toBeNull();
  });

  it("always reports an owner-prefixed slug", () => {
    for (const owner of ["ya", "ps"] as const) {
      const hit = pickOwnedOverDefault([psDefault, yaOwned], owner);
      expect(hit?.slug).toMatch(/^(ps|ya)-quiz-\d{2}$/);
      expect(hit?.slug.startsWith(`${hit?.instructor_id}-`)).toBe(true);
    }
  });
});

describe("resolveModuleForQuiz", () => {
  function stubModules(rows: unknown[]) {
    const or = vi.fn().mockResolvedValue({ data: rows, error: null });
    const eq = vi.fn(() => ({ or }));
    const select = vi.fn(() => ({ eq }));
    fromMock.mockReturnValue({ select });
    return { select, eq, or };
  }

  it("reads the instructor's tier PLUS the default tier in one query", async () => {
    const { eq, or } = stubModules([psDefault, yaOwned]);
    const hit = await resolveModuleForQuiz(5, "ya");
    expect(eq).toHaveBeenCalledWith("quiz_number", 5);
    expect(or).toHaveBeenCalledWith("instructor_id.eq.ya,instructor_id.eq.ps");
    expect(hit?.id).toBe("m-ya");
  });

  it("asks for the default tier only when the owner IS the default owner", async () => {
    const { or } = stubModules([psDefault]);
    await resolveModuleForQuiz(5, "ps");
    expect(or).toHaveBeenCalledWith("instructor_id.eq.ps");
  });

  it("asks for the default tier only when there is no owner", async () => {
    const { or } = stubModules([psDefault]);
    await resolveModuleForQuiz(5, null);
    expect(or).toHaveBeenCalledWith("instructor_id.eq.ps");
  });

  it("returns null when the number is unseeded", async () => {
    stubModules([]);
    expect(await resolveModuleForQuiz(99, "ya")).toBeNull();
  });

  it("rejects an owner that is not a known instructor id (no or-clause injection)", async () => {
    await expect(
      resolveModuleForQuiz(5, "ya,instructor_id.not.is.null" as never)
    ).rejects.toThrow(/invalid owner/);
    expect(fromMock).not.toHaveBeenCalled();
  });
});

describe("ownerForAttempt — billing attribution must never break a grade", () => {
  function stubAttempt(result: { data?: unknown; error?: unknown }) {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: result.data ?? null,
      error: result.error ?? null,
    });
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    fromMock.mockReturnValue({ select });
  }

  it("resolves attempt -> account -> section -> instructor", async () => {
    stubAttempt({ data: { accounts: { sections: { instructor_id: "ya" } } } });
    expect(await ownerForAttempt("at1")).toBe("ya");
  });

  it("tolerates the array-shaped embed some PostgREST versions return", async () => {
    stubAttempt({ data: { accounts: [{ sections: [{ instructor_id: "ps" }] }] } });
    expect(await ownerForAttempt("at1")).toBe("ps");
  });

  it("returns null (shared key) for a section with no instructor", async () => {
    stubAttempt({ data: { accounts: { sections: { instructor_id: null } } } });
    expect(await ownerForAttempt("at1")).toBeNull();
  });

  it("returns null for an unknown instructor id rather than trusting it", async () => {
    stubAttempt({ data: { accounts: { sections: { instructor_id: "zz" } } } });
    expect(await ownerForAttempt("at1")).toBeNull();
  });

  it("SWALLOWS a DB error and returns null — a grade must not be lost to billing", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    stubAttempt({ error: { message: "boom" } });
    // It runs inside evaluateItem's try block: a throw here would be stored as
    // a failed eval, costing the student their feedback.
    await expect(ownerForAttempt("at1")).resolves.toBeNull();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("ownerForSection", () => {
  function stubSection(row: unknown) {
    const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    fromMock.mockReturnValue({ select });
  }

  it("returns the section's instructor", async () => {
    stubSection({ instructor_id: "ya" });
    expect(await ownerForSection("ya_a")).toBe("ya");
  });

  it("returns null for an unknown section", async () => {
    stubSection(null);
    expect(await ownerForSection("nope")).toBeNull();
  });
});
