// Pure CSV builder for per-session export. RFC-4180 quoting + Excel/Sheets
// formula-injection guarding. Timestamps render in America/Los_Angeles (the
// course timezone). MCQ answers render as the chosen choice's text, and an
// mcq_score column is added only when the snapshot has gradable MCQ fields.
//
// Ported from in_class_work_app/web/src/lib/csv.ts, EXTENDED for the
// consolidation (plan §10 phase 3): the legacy `cohort` column is replaced by
// explicit `section` + `instructor` columns (filter chain: submission → session
// → section_id → sections.instructor_id), and student identity comes from the
// students join (SubmissionWithStudent) instead of denormalized columns.

import { effectiveSubmittedAt } from "./live";
import { scoreMcq } from "./questions";
import type { SubmissionWithStudent } from "./sessions";
import type { QuestionField, SessionRow } from "./types";

const TZ = "America/Los_Angeles";

function fmtTs(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  // e.g. "2026-09-01 14:32:05 PDT"
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).formatToParts(new Date(t));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")} ${get("timeZoneName")}`;
}

/** Quote one field per RFC-4180 and neutralize spreadsheet formula injection. */
export function escapeCsv(value: unknown): string {
  let s = value == null ? "" : String(value);
  // Formula-injection guard: a leading =, +, -, @, tab or CR can trigger
  // formula evaluation in Excel/Sheets. Prefix with a single quote.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/** The session's section resolved for export (label + owning instructor). */
export interface CsvSectionInfo {
  section_label: string;
  instructor_name: string | null; // null = shared/debug section (no instructor)
}

export function buildSessionCsv(
  session: Pick<SessionRow, "fields" | "closes_at" | "closed_at">,
  sectionInfo: CsvSectionInfo,
  submissions: SubmissionWithStudent[],
  now: number
): string {
  const fields = session.fields as QuestionField[];
  const hasScore = fields.some((f) => f.type === "mcq" && f.correct_choice);

  const header = [
    "student_name",
    "student_id",
    "email",
    "section",
    "instructor",
    ...fields.map((f) => f.label),
    ...(hasScore ? ["mcq_score"] : []),
    "submitted_at",
    "updated_at",
  ];

  const choiceText = (f: QuestionField, val: string): string => {
    if (f.type !== "mcq") return val;
    const c = (f.choices ?? []).find((x) => x.id === val);
    return c ? c.text : val;
  };

  const rows = submissions.map((sub) => {
    const cells: string[] = [
      sub.student_name,
      sub.student_id,
      sub.email ?? "",
      sectionInfo.section_label,
      sectionInfo.instructor_name ?? "",
    ];
    for (const f of fields) {
      const v = sub.responses?.[f.id] ?? "";
      cells.push(choiceText(f, v));
    }
    if (hasScore) {
      const s = scoreMcq(fields, sub.responses ?? {});
      cells.push(s ? `${s.correct}/${s.total}` : "");
    }
    cells.push(fmtTs(effectiveSubmittedAt(sub, session, now)));
    cells.push(fmtTs(sub.updated_at));
    return cells;
  });

  return [header, ...rows].map((r) => r.map(escapeCsv).join(",")).join("\r\n") + "\r\n";
}
