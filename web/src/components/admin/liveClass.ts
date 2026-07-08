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

export const PRESETS = [5, 10, 15, 30];

export function fmtRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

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
