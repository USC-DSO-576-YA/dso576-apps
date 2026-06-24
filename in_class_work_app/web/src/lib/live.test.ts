import { describe, it, expect } from "vitest";
import {
  isLive,
  sessionEnded,
  effectiveSubmittedAt,
  canAccept,
  validateSubmission,
  SUBMIT_GRACE_MS,
} from "./live";
import type { QuestionField } from "./types";

const T0 = Date.parse("2026-09-01T18:00:00Z");
const closesAt = "2026-09-01T18:05:00Z"; // 5 min later
const closeMs = Date.parse(closesAt);

const session = (over: Partial<{ closes_at: string; closed_at: string | null; fields: QuestionField[] }> = {}) => ({
  closes_at: closesAt,
  closed_at: null as string | null,
  fields: [
    { id: "a", type: "text", label: "A", required: true },
    {
      id: "q",
      type: "mcq",
      label: "Q",
      required: true,
      choices: [
        { id: "x", text: "X" },
        { id: "y", text: "Y" },
      ],
      correct_choice: "y",
    },
  ] as QuestionField[],
  ...over,
});

describe("isLive", () => {
  it("is live before closes_at", () => {
    expect(isLive(session(), T0)).toBe(true);
  });
  it("is not live exactly at closes_at", () => {
    expect(isLive(session(), closeMs)).toBe(false);
  });
  it("is not live after closes_at", () => {
    expect(isLive(session(), closeMs + 1)).toBe(false);
  });
  it("is not live when closed_at is set, even before closes_at", () => {
    expect(isLive(session({ closed_at: "2026-09-01T18:02:00Z" }), T0)).toBe(false);
  });
});

describe("sessionEnded / effectiveSubmittedAt", () => {
  it("ended once past closes_at", () => {
    expect(sessionEnded(session(), closeMs)).toBe(true);
    expect(sessionEnded(session(), T0)).toBe(false);
  });
  it("explicit submitted_at always wins", () => {
    const sub = { submitted_at: "2026-09-01T18:03:00Z", updated_at: "2026-09-01T18:04:00Z" };
    expect(effectiveSubmittedAt(sub, session(), T0)).toBe("2026-09-01T18:03:00Z");
  });
  it("auto-submits a draft once the session has ended (uses updated_at)", () => {
    const sub = { submitted_at: null, updated_at: "2026-09-01T18:04:30Z" };
    expect(effectiveSubmittedAt(sub, session(), closeMs + 10)).toBe("2026-09-01T18:04:30Z");
  });
  it("returns null for an unsubmitted draft while still live", () => {
    const sub = { submitted_at: null, updated_at: "2026-09-01T18:01:00Z" };
    expect(effectiveSubmittedAt(sub, session(), T0)).toBeNull();
  });
});

describe("canAccept (grace window)", () => {
  it("accepts autosave within grace after closes_at", () => {
    expect(canAccept(session(), closeMs + SUBMIT_GRACE_MS - 1, false)).toBe(true);
  });
  it("rejects autosave past the grace window", () => {
    expect(canAccept(session(), closeMs + SUBMIT_GRACE_MS + 1, false)).toBe(false);
  });
  it("rejects finalize the instant the session closes (no grace)", () => {
    expect(canAccept(session(), closeMs, true)).toBe(false);
    expect(canAccept(session(), closeMs - 1, true)).toBe(true);
  });
  it("rejects everything once manually closed", () => {
    expect(canAccept(session({ closed_at: "2026-09-01T18:01:00Z" }), T0, false)).toBe(false);
  });
});

describe("validateSubmission", () => {
  it("rejects when not live (closed)", () => {
    const r = validateSubmission(session(), { name: "Ava", responses: {} }, closeMs + SUBMIT_GRACE_MS + 100);
    expect(r).toMatchObject({ ok: false, error: "closed" });
  });
  it("rejects an empty name", () => {
    const r = validateSubmission(session(), { name: "   ", responses: {} }, T0);
    expect(r).toMatchObject({ ok: false, error: "no_name" });
  });
  it("rejects an invalid MCQ choice", () => {
    const r = validateSubmission(session(), { name: "Ava", responses: { q: "zzz" } }, T0);
    expect(r).toMatchObject({ ok: false, error: "bad_choice" });
  });
  it("accepts a valid autosave (partial draft, required not enforced)", () => {
    const r = validateSubmission(session(), { name: "Ava", responses: { a: "hi" } }, T0);
    expect(r.ok).toBe(true);
  });
  it("rejects finalize when a required field is blank", () => {
    const r = validateSubmission(session(), { name: "Ava", responses: { a: "hi" }, finalize: true }, T0);
    expect(r).toMatchObject({ ok: false, error: "incomplete" });
  });
  it("accepts finalize when all required fields are filled", () => {
    const r = validateSubmission(
      session(),
      { name: "Ava", responses: { a: "hi", q: "y" }, finalize: true },
      T0
    );
    expect(r.ok).toBe(true);
  });
  it("ignores stray response keys not in the snapshot", () => {
    const r = validateSubmission(session(), { name: "Ava", responses: { ghost: "x", a: "ok" } }, T0);
    expect(r.ok && r.responses).toEqual({ a: "ok" });
  });
});
