// Pure liveness + submit-validation logic. The server is authoritative on time;
// these functions take an injected `now` (epoch ms) so they're deterministic and
// unit-testable without fake timers or a DB.

import type { QuestionField, SessionRow, SubmissionRow } from "./types";

// Grace window: a student's final autosave can land just AFTER closes_at (a
// debounced/sendBeacon flush in flight). We accept autosave writes within this
// window so the last keystrokes aren't lost; explicit finalize is NOT extended.
export const SUBMIT_GRACE_MS = 5000;

function ms(iso: string): number {
  return Date.parse(iso);
}

/** A session is live (students may see/answer it) iff not closed and before closes_at. */
export function isLive(session: Pick<SessionRow, "closes_at" | "closed_at">, now: number): boolean {
  if (session.closed_at) return false;
  return now < ms(session.closes_at);
}

/** A session has ended (for grading/auto-submit) iff manually closed OR past closes_at. */
export function sessionEnded(
  session: Pick<SessionRow, "closes_at" | "closed_at">,
  now: number
): boolean {
  return !!session.closed_at || now >= ms(session.closes_at);
}

/**
 * The submitted_at to use for grading. Explicit submit wins; otherwise, once the
 * session has ended, the latest autosaved draft counts as auto-submitted at its
 * updated_at. Returns null only while the session is still live and unsubmitted.
 */
export function effectiveSubmittedAt(
  submission: Pick<SubmissionRow, "submitted_at" | "updated_at">,
  session: Pick<SessionRow, "closes_at" | "closed_at">,
  now: number
): string | null {
  if (submission.submitted_at) return submission.submitted_at;
  if (sessionEnded(session, now)) return submission.updated_at;
  return null;
}

/** Can a submit/autosave write be accepted right now? */
export function canAccept(
  session: Pick<SessionRow, "closes_at" | "closed_at">,
  now: number,
  finalize: boolean
): boolean {
  if (session.closed_at) return false; // manually closed: no more writes
  if (finalize) return now < ms(session.closes_at);
  return now < ms(session.closes_at) + SUBMIT_GRACE_MS; // autosave grace
}

export interface SubmitBody {
  name?: unknown;
  responses?: unknown;
  finalize?: unknown;
}

export type SubmitValidation =
  | { ok: true; name: string; responses: Record<string, string>; finalize: boolean }
  | { ok: false; error: string };

// Caps to keep the public endpoint from being abused.
const MAX_NAME = 120;
const MAX_FIELD_CHARS = 5000;
const MAX_FIELDS = 50;

/**
 * Validate a student submission against the session's snapshot fields.
 * Enforces: write window, non-empty name, valid MCQ choices, size caps, and —
 * only on explicit finalize — that required fields are filled.
 */
export function validateSubmission(
  session: Pick<SessionRow, "closes_at" | "closed_at" | "fields">,
  body: SubmitBody,
  now: number
): SubmitValidation {
  const finalize = body.finalize === true;
  if (!canAccept(session, now, finalize)) return { ok: false, error: "closed" };

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return { ok: false, error: "no_name" };
  if (name.length > MAX_NAME) return { ok: false, error: "name_too_long" };

  if (body.responses === null || typeof body.responses !== "object" || Array.isArray(body.responses)) {
    return { ok: false, error: "bad_request" };
  }
  const raw = body.responses as Record<string, unknown>;
  if (Object.keys(raw).length > MAX_FIELDS) return { ok: false, error: "too_many_fields" };

  const fields = session.fields as QuestionField[];
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const responses: Record<string, string> = {};

  for (const [fid, val] of Object.entries(raw)) {
    const field = fieldById.get(fid);
    if (!field) continue; // ignore stray keys not in the snapshot
    if (typeof val !== "string") return { ok: false, error: "bad_request" };
    if (val.length > MAX_FIELD_CHARS) return { ok: false, error: "answer_too_long" };
    if (field.type === "mcq" && val !== "") {
      const ok = (field.choices ?? []).some((c) => c.id === val);
      if (!ok) return { ok: false, error: "bad_choice" };
    }
    responses[fid] = val;
  }

  if (finalize) {
    for (const f of fields) {
      if (!f.required) continue;
      const v = (responses[f.id] ?? "").trim();
      if (!v) return { ok: false, error: "incomplete" };
    }
  }

  return { ok: true, name, responses, finalize };
}
