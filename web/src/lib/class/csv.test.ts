import { describe, it, expect } from "vitest";
import { escapeCsv, buildSessionCsv, type CsvSectionInfo } from "./csv";
import type { SubmissionWithAccount } from "./sessions";
import type { QuestionField, SessionRow } from "./types";

// Ported from in_class_work_app csv.test.ts, adapted to the consolidation:
// student identity comes from the students join (SubmissionWithAccount) and the
// legacy cohort column is replaced by section + instructor columns (plan phase 3).

describe("escapeCsv", () => {
  it("leaves a plain value untouched", () => {
    expect(escapeCsv("Ava")).toBe("Ava");
  });
  it("quotes values with commas/quotes/newlines", () => {
    expect(escapeCsv("a,b")).toBe('"a,b"');
    expect(escapeCsv('he said "hi"')).toBe('"he said ""hi"""');
    expect(escapeCsv("line1\nline2")).toBe('"line1\nline2"');
  });
  it("neutralizes formula injection with a leading quote", () => {
    expect(escapeCsv("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(escapeCsv("+1")).toBe("'+1");
    expect(escapeCsv("@cmd")).toBe("'@cmd");
  });
});

const fields: QuestionField[] = [
  { id: "interesting", type: "text", label: "Most interesting", required: true },
  {
    id: "q",
    type: "mcq",
    label: "Predict",
    required: true,
    choices: [
      { id: "a", text: "one" },
      { id: "b", text: "two" },
    ],
    correct_choice: "b",
  },
];

const session: Pick<SessionRow, "fields" | "closes_at" | "closed_at" | "opened_at"> = {
  fields,
  opened_at: "2026-09-01T18:00:00Z",
  closes_at: "2026-09-01T18:05:00Z",
  closed_at: null,
};

const sectionInfo: CsvSectionInfo = {
  section_label: "Mon/Wed 12:30 pm",
  instructor_name: "Peng Shi",
};

const sub = (over: Partial<SubmissionWithAccount>): SubmissionWithAccount => ({
  id: "s1",
  session_id: "sess",
  account_id: "123",
  handle: "ava-martinez",
  is_preview: false,
  responses: { interesting: "loops", q: "b" },
  submitted: false,
  ...over,
});

describe("buildSessionCsv", () => {
  const after = Date.parse("2026-09-01T18:06:00Z"); // session ended

  it("emits header with section/instructor, field labels and mcq_score (gradable MCQ present)", () => {
    const csv = buildSessionCsv(session, sectionInfo, [sub({})], after);
    const header = csv.split("\r\n")[0];
    expect(header).toBe(
      "handle,account_id,section,instructor,Most interesting,Predict,mcq_score,submitted,date"
    );
  });

  it("fills the section + instructor columns for every row", () => {
    const csv = buildSessionCsv(session, sectionInfo, [sub({})], after);
    const row = csv.split("\r\n")[1];
    expect(row).toContain("Mon/Wed 12:30 pm");
    expect(row).toContain("Peng Shi");
  });

  it("leaves instructor blank for a shared/debug section (no instructor)", () => {
    const csv = buildSessionCsv(session, { section_label: "Debug", instructor_name: null }, [sub({})], after);
    const row = csv.split("\r\n")[1];
    // handle(0), account_id(1), section(2), instructor(3)
    expect(row.split(",")[3]).toBe("");
  });

  it("renders MCQ as choice text and auto-scores it", () => {
    const csv = buildSessionCsv(session, sectionInfo, [sub({})], after);
    const row = csv.split("\r\n")[1];
    expect(row).toContain("loops");
    expect(row).toContain("two"); // choice text, not "b"
    expect(row).toContain("1/1"); // correct
  });

  it("counts an unsubmitted draft as auto-submitted once the session ended", () => {
    const csv = buildSessionCsv(session, sectionInfo, [sub({ submitted: false })], after);
    const row = csv.split("\r\n")[1];
    // the `submitted` column (second-to-last, before `date`) reads "true"
    // once the session has ended, even for an unsubmitted draft
    const cols = row.split(",");
    expect(cols[cols.length - 2]).toBe("true");
  });

  it("omits the mcq_score column when no gradable MCQ exists", () => {
    const textOnly: typeof session = {
      ...session,
      fields: [{ id: "interesting", type: "text", label: "Most interesting", required: true }],
    };
    const csv = buildSessionCsv(textOnly, sectionInfo, [sub({ responses: { interesting: "x" } })], after);
    expect(csv.split("\r\n")[0]).toBe(
      "handle,account_id,section,instructor,Most interesting,submitted,date"
    );
  });

  it("escapes a formula-injection answer", () => {
    const csv = buildSessionCsv(session, sectionInfo, [sub({ responses: { interesting: "=1+1", q: "a" } })], after);
    expect(csv).toContain("'=1+1");
  });
});
