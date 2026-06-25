import { describe, it, expect } from "vitest";
import { escapeCsv, buildSessionCsv } from "./csv";
import type { QuestionField, SessionRow, SubmissionRow } from "./types";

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

const session: Pick<SessionRow, "fields" | "closes_at" | "closed_at"> = {
  fields,
  closes_at: "2026-09-01T18:05:00Z",
  closed_at: null,
};

const sub = (over: Partial<SubmissionRow>): SubmissionRow => ({
  id: "s1",
  session_id: "sess",
  student_name: "Ava Martinez",
  name_key: "ava martinez",
  identity_key: "ava martinez",
  student_id: "123",
  email: null,
  cohort: null,
  responses: { interesting: "loops", q: "b" },
  submitted_at: null,
  updated_at: "2026-09-01T18:04:30Z",
  ...over,
});

describe("buildSessionCsv", () => {
  const after = Date.parse("2026-09-01T18:06:00Z"); // session ended

  it("emits header with field labels and mcq_score (gradable MCQ present)", () => {
    const csv = buildSessionCsv(session, [sub({})], after);
    const header = csv.split("\r\n")[0];
    expect(header).toBe("student_name,student_id,email,cohort,Most interesting,Predict,mcq_score,submitted_at,updated_at");
  });

  it("renders MCQ as choice text and auto-scores it", () => {
    const csv = buildSessionCsv(session, [sub({})], after);
    const row = csv.split("\r\n")[1];
    expect(row).toContain("loops");
    expect(row).toContain("two"); // choice text, not "b"
    expect(row).toContain("1/1"); // correct
  });

  it("counts an unsubmitted draft as auto-submitted once the session ended", () => {
    const csv = buildSessionCsv(session, [sub({ submitted_at: null })], after);
    const row = csv.split("\r\n")[1];
    // submitted_at column is non-empty (derived from updated_at)
    const cols = row.split(",");
    expect(cols[cols.length - 2]).not.toBe("");
  });

  it("omits the mcq_score column when no gradable MCQ exists", () => {
    const textOnly: typeof session = {
      ...session,
      fields: [{ id: "interesting", type: "text", label: "Most interesting", required: true }],
    };
    const csv = buildSessionCsv(textOnly, [sub({ responses: { interesting: "x" } })], after);
    expect(csv.split("\r\n")[0]).toBe("student_name,student_id,email,cohort,Most interesting,submitted_at,updated_at");
  });

  it("escapes a formula-injection answer", () => {
    const csv = buildSessionCsv(session, [sub({ responses: { interesting: "=1+1", q: "a" } })], after);
    expect(csv).toContain("'=1+1");
  });
});
