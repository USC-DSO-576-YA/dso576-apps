// Pure CSV builder for per-session export (plan §4.5 / §5): HANDLE-keyed,
// date-only, and the `submitted` boolean instead of submitted_at/updated_at
// timestamps (an account-linked export carries no time-of-day — plan §2.5).
// RFC-4180 quoting + Excel/Sheets formula-injection guarding. MCQ answers
// render as the chosen choice's text; an mcq_score column is added only when
// the snapshot has gradable MCQ fields. No name/email columns — the join key to
// the instructor's own record (outside this repo) is the handle.

import { escapeCsv } from "../core/csv";
import { effectiveSubmitted } from "./live";
import { scoreMcq } from "./questions";
import type { SubmissionWithAccount } from "./sessions";
import type { QuestionField, SessionRow } from "./types";

const TZ = "America/Los_Angeles";

/** A session's opened_at rendered as a Pacific DATE ("YYYY-MM-DD"). */
function fmtDate(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(t));
}

// The escaper itself lives in core/csv.ts (shared with the accounts export);
// re-exported here for existing importers/tests.
export { escapeCsv };

/** The session's section resolved for export (label + owning instructor). */
export interface CsvSectionInfo {
  section_label: string;
  instructor_name: string | null; // null = shared/debug section (no instructor)
}

export function buildSessionCsv(
  session: Pick<SessionRow, "fields" | "closes_at" | "closed_at" | "opened_at">,
  sectionInfo: CsvSectionInfo,
  submissions: SubmissionWithAccount[],
  now: number
): string {
  const fields = session.fields as QuestionField[];
  const hasScore = fields.some((f) => f.type === "mcq" && f.correct_choice);
  const date = fmtDate(session.opened_at);

  const header = [
    "handle",
    "account_id",
    "section",
    "instructor",
    ...fields.map((f) => f.label),
    ...(hasScore ? ["mcq_score"] : []),
    "submitted",
    "date",
  ];

  const choiceText = (f: QuestionField, val: string): string => {
    if (f.type !== "mcq") return val;
    const c = (f.choices ?? []).find((x) => x.id === val);
    return c ? c.text : val;
  };

  const rows = submissions.map((sub) => {
    const cells: string[] = [
      sub.handle,
      sub.account_id,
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
    cells.push(effectiveSubmitted(sub, session, now) ? "true" : "false");
    cells.push(date);
    return cells;
  });

  return [header, ...rows].map((r) => r.map(escapeCsv).join(",")).join("\r\n") + "\r\n";
}
