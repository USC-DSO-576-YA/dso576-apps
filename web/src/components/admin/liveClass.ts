// Types + pure helpers for the Live Class tab (split out of LiveClassTab.tsx).

import type { ClientField, QuestionField, QuestionRow } from "@/lib/class/types";

export interface LiveInfo {
  session_id: string;
  section_id: string;
  title: string;
  slug: string | null;
  label: string | null;
  opened_at: string;
  closes_at: string;
}
export interface AdminState {
  server_now: string;
  questions: QuestionRow[];
  live: LiveInfo | null;
}
export interface SectionItem {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
}
export interface SessionItem {
  id: string;
  section_id: string;
  title: string;
  label: string | null;
  opened_at: string;
  closed_at: string | null;
  live: boolean;
  submission_count: number;
}

// A pending "launch": a question (or a blank box) being previewed before opening.
export type LaunchTarget = { mode: "question"; question: QuestionRow } | { mode: "blank" };

export interface MonitorField {
  id: string;
  label: string;
  type: string;
  choices: { id: string; text: string }[] | null;
  correct_choice: string | null;
}
export interface Monitor {
  fields: MonitorField[];
  section_id: string;
  submissions: {
    student_id: string;
    student_name: string;
    email: string | null;
    is_preview: boolean; // shown with a "(preview)" pill; excluded from counts/tally
    responses: Record<string, string>;
    submitted: boolean;
    updated_at: string;
  }[];
  submitted_count: number; // server-side: excludes preview submissions
  non_submitters: { student_id: string; name: string; email: string | null }[];
  roster_count: number; // server-side: excludes preview students
}

// --- Incremental monitor poll (2026-07 load reduction) -----------------------
// GET …/submissions?since=<cursor> returns only the submissions that changed
// at/after the cursor; counts, non-submitters, `cursor` and `total` stay
// server-authoritative every poll. The client merges changed rows into what it
// already holds — pure, so it unit-tests without fetch.

export interface MonitorPayload extends Monitor {
  /** True when the server answered an incremental (?since=) request. */
  incremental: boolean;
  /** Max updated_at across ALL of the session's submissions (next `since`). */
  cursor: string | null;
  /** Total submission rows server-side — a merged-map mismatch means reset. */
  total: number;
}

/**
 * Merge a monitor poll payload into the previously held monitor. Full payloads
 * replace outright; incremental ones upsert the changed submissions by
 * student_id (idempotent — the cursor boundary row is re-sent) and keep the
 * full list ordered by updated_at ascending, exactly like a full fetch.
 * `needsFull: true` = the merge can't be trusted (row count drifted from the
 * server's total, or there is nothing to merge into) — refetch without a cursor.
 */
export function mergeMonitor(
  prev: Monitor | null,
  incoming: MonitorPayload
): { monitor: Monitor; needsFull: boolean } {
  if (!incoming.incremental) return { monitor: incoming, needsFull: false };
  if (prev === null) return { monitor: incoming, needsFull: true };
  const byId = new Map(prev.submissions.map((s) => [s.student_id, s]));
  for (const s of incoming.submissions) byId.set(s.student_id, s);
  const submissions = [...byId.values()].sort((a, b) =>
    a.updated_at.localeCompare(b.updated_at)
  );
  return {
    monitor: { ...incoming, submissions },
    needsFull: byId.size !== incoming.total,
  };
}

// --- Session digest (SessionsCard's expandable "Responses" view) -------------
// Pure reshaping of the monitor payload so it unit-tests without fetch: one
// entry per TEXT field with its non-blank answers, NEWEST FIRST. Preview
// answers are SHOWN with the same "(preview)" pill as the live monitor but
// excluded from the count (instructor test runs never inflate a class read).

export interface DigestAnswer {
  student_id: string;
  student_name: string;
  is_preview: boolean;
  text: string;
  updated_at: string;
}
export interface DigestField {
  id: string;
  label: string;
  answers: DigestAnswer[]; // newest first; blanks dropped
  count: number; // non-preview answers only
}

export function buildSessionDigest(
  monitor: Pick<Monitor, "fields" | "submissions">
): DigestField[] {
  const subs = [...monitor.submissions].sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at)
  );
  return monitor.fields
    .filter((f) => f.type === "text")
    .map((f) => {
      const answers = subs
        .map((s) => ({
          student_id: s.student_id,
          student_name: s.student_name,
          is_preview: s.is_preview,
          text: (s.responses[f.id] ?? "").trim(),
          updated_at: s.updated_at,
        }))
        .filter((a) => a.text !== "");
      return {
        id: f.id,
        label: f.label,
        answers,
        count: answers.filter((a) => !a.is_preview).length,
      };
    });
}

export const PRESETS = [5, 10, 15, 30];

// fmtRemaining lives in @/components/shared/useServerClock (the ONE copy).

export function defaultRunLabel(slug: string): string {
  const d = new Date();
  const mm = (d.getMonth() + 1).toString().padStart(2, "0");
  const dd = d.getDate().toString().padStart(2, "0");
  return `${mm}-${dd}-${slug}`;
}

export function toPreviewField(f: QuestionField): ClientField {
  return {
    id: f.id,
    type: f.type,
    label: f.label,
    required: f.required === true,
    size: f.type === "text" && (f.size === "short" || f.size === "long") ? f.size : null,
    choices: f.type === "mcq" ? (f.choices ?? []).map((c) => ({ id: c.id, text: c.text })) : null,
  };
}
