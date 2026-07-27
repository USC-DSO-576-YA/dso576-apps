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
  is_warmup: boolean;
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
  is_warmup: boolean; // badge the monitor "warm-up (doesn't count)"
  submissions: {
    account_id: string;
    handle: string;
    is_preview: boolean; // shown with a "(preview)" pill; excluded from counts/tally
    responses: Record<string, string>;
    submitted: boolean;
  }[];
  submitted_count: number; // server-side: excludes preview submissions
  non_submitters: { account_id: string; handle: string }[];
  roster_count: number; // server-side: excludes preview accounts
}

// --- Session digest (SessionsCard's expandable "Responses" view) -------------
// Pure reshaping of the monitor payload so it unit-tests without fetch: one
// entry per TEXT (or CODE — typed-answer) field with its non-blank answers,
// NEWEST FIRST. Preview answers are SHOWN with the same "(preview)" pill as
// the live monitor but excluded from the count (instructor test runs never
// inflate a class read).

export interface DigestAnswer {
  account_id: string;
  handle: string;
  is_preview: boolean;
  text: string;
}
export interface DigestField {
  id: string;
  label: string;
  type: string; // "text" | "code" — code answers render as a mono block
  answers: DigestAnswer[]; // server order (id asc); blanks dropped
  count: number; // non-preview answers only
}

export function buildSessionDigest(
  monitor: Pick<Monitor, "fields" | "submissions">
): DigestField[] {
  // Submissions carry no timestamp now (plan §2.5) — present in server order
  // (icw_submissions.id asc), reversed so the most recent submitters lead.
  const subs = [...monitor.submissions].reverse();
  return monitor.fields
    .filter((f) => f.type === "text" || f.type === "code")
    .map((f) => {
      const answers = subs
        .map((s) => ({
          account_id: s.account_id,
          handle: s.handle,
          is_preview: s.is_preview,
          text: (s.responses[f.id] ?? "").trim(),
        }))
        .filter((a) => a.text !== "");
      return {
        id: f.id,
        label: f.label,
        type: f.type,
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
