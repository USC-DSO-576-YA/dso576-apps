import { describe, it, expect } from "vitest";
import { HttpError } from "../http";
import {
  cleanAccountPatch,
  parseRosterCsv,
  buildImportPlan,
  toCsv,
  type ExistingAccountLite,
} from "./accounts";

// core/accounts pure-logic tests (plan §6 Roster tab): the admin edit
// validation (incl. the GH_RE gate on THE admin-only GitHub change path), the
// CSV import parse + upsert plan (import_roster.py semantics), and the CSV
// renderer. Scope enforcement of the DB-backed functions is covered at the
// route level (roster route tests) — this file needs no DB.

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return e.code;
    throw e;
  }
  return "";
}

describe("cleanAccountPatch — admin edit validation", () => {
  it("accepts + normalizes a full patch", () => {
    expect(
      cleanAccountPatch({
        name: "  Ada Lovelace ",
        email: " Ada@USC.edu ",
        github_username: "@ada-l",
        section_id: "mon_wed",
      })
    ).toEqual({
      name: "Ada Lovelace",
      email: "ada@usc.edu",
      github_username: "ada-l",
      section_id: "mon_wed",
    });
  });

  it("only touches present fields (absent ≠ cleared)", () => {
    expect(cleanAccountPatch({ name: "Ada Lovelace" })).toEqual({ name: "Ada Lovelace" });
    expect(cleanAccountPatch({})).toEqual({});
  });

  it("empty email / github clear to null", () => {
    expect(cleanAccountPatch({ email: "  ", github_username: "" })).toEqual({
      email: null,
      github_username: null,
    });
  });

  it("enforces GH_RE on the github username (admin-only change path)", () => {
    expect(code(() => cleanAccountPatch({ github_username: "-leading" }))).toBe("bad_github");
    expect(code(() => cleanAccountPatch({ github_username: "double--hyphen" }))).toBe(
      "bad_github"
    );
    expect(code(() => cleanAccountPatch({ github_username: "has space" }))).toBe("bad_github");
    expect(code(() => cleanAccountPatch({ github_username: "x".repeat(40) }))).toBe(
      "bad_github"
    );
    // Valid form passes (leading '@' pasted by humans is stripped).
    expect(cleanAccountPatch({ github_username: "@Valid-User1" })).toEqual({
      github_username: "Valid-User1",
    });
  });

  it("normalizes a pasted GitHub profile URL to the bare username (week-1 reality)", () => {
    expect(cleanAccountPatch({ github_username: "https://github.com/OctoCat/" })).toEqual({
      github_username: "OctoCat",
    });
    expect(
      cleanAccountPatch({ github_username: "github.com/octocat?tab=repositories" })
    ).toEqual({ github_username: "octocat" });
    // An email is NOT a username — clean bad_github, never a mangled value.
    expect(code(() => cleanAccountPatch({ github_username: "ada@usc.edu" }))).toBe(
      "bad_github"
    );
  });

  it("rejects bad names / emails / sections with field codes", () => {
    expect(code(() => cleanAccountPatch({ name: "A" }))).toBe("bad_name");
    expect(code(() => cleanAccountPatch({ name: 42 }))).toBe("bad_name");
    expect(code(() => cleanAccountPatch({ email: "not-an-email" }))).toBe("bad_email");
    expect(code(() => cleanAccountPatch({ section_id: "" }))).toBe("bad_section");
  });
});

describe("parseRosterCsv — flexible headers, bad rows reported", () => {
  it("parses name/email headers (script-compatible) + optional github", () => {
    const { rows, skipped } = parseRosterCsv(
      "Name,USC Email,GitHub\nAda Lovelace,ADA@usc.edu,ada-l\nAlan Turing,alan@usc.edu,\n"
    );
    expect(skipped).toEqual([]);
    expect(rows).toEqual([
      { line: 1, name: "Ada Lovelace", email: "ada@usc.edu", github_username: "ada-l" },
      { line: 2, name: "Alan Turing", email: "alan@usc.edu", github_username: null },
    ]);
  });

  it("builds the name from first+last columns", () => {
    const { rows } = parseRosterCsv("First Name,Last Name,Email\nAda,Lovelace,ada@usc.edu\n");
    expect(rows[0].name).toBe("Ada Lovelace");
  });

  it("handles quoted cells with commas", () => {
    const { rows } = parseRosterCsv('name,email\n"Lovelace, Ada",ada@usc.edu\n');
    expect(rows[0].name).toBe("Lovelace, Ada");
  });

  it("skips bad-email / duplicate / bad-github rows with reasons", () => {
    const { rows, skipped } = parseRosterCsv(
      [
        "name,email,github",
        "Ada,ada@usc.edu,ada-l",
        "NoEmail,,x",
        "Dupe,ada@usc.edu,",
        "BadGh,gh@usc.edu,-nope",
      ].join("\n")
    );
    expect(rows).toHaveLength(1);
    expect(skipped).toEqual([
      { line: 2, reason: "missing_or_bad_email" },
      { line: 3, reason: "duplicate_email_in_file" },
      { line: 4, reason: "bad_github" },
    ]);
  });

  it("throws clean codes for an unusable header / empty file", () => {
    expect(code(() => parseRosterCsv("just-one-line"))).toBe("csv_empty");
    expect(code(() => parseRosterCsv("a,b\n1,2"))).toBe("csv_no_email_column");
    expect(code(() => parseRosterCsv("email\nada@usc.edu"))).toBe("csv_no_name_column");
  });
});

describe("buildImportPlan — import_roster.py upsert semantics, one section", () => {
  const existing: ExistingAccountLite[] = [
    { id: "s1", email: "ada@usc.edu", section_id: "mon_wed", on_roster: true },
    { id: "s2", email: "left@usc.edu", section_id: "mon_wed", on_roster: true },
    { id: "s3", email: "other@usc.edu", section_id: "tue_thu", on_roster: true },
    { id: "s4", email: "gone@usc.edu", section_id: "mon_wed", on_roster: false },
    { id: "s5", email: null, section_id: "mon_wed", on_roster: true },
  ];
  const rows = [
    { line: 1, name: "Ada Lovelace", email: "ada@usc.edu", github_username: null },
    { line: 2, name: "New Student", email: "new@usc.edu", github_username: null },
  ];

  it("matches by email → update; unmatched → add", () => {
    const plan = buildImportPlan(rows, existing, "mon_wed");
    expect(plan.toUpdate).toEqual([{ row: rows[0], account_id: "s1" }]);
    expect(plan.toAdd).toEqual([rows[1]]);
  });

  it("flags ONLY this section's on-roster students absent from the file", () => {
    const plan = buildImportPlan(rows, existing, "mon_wed");
    // s2 (in section, absent) + s5 (in section, no email — can't match) flagged;
    // s3 (other section) and s4 (already off-roster) untouched.
    expect(plan.toFlagAbsent.sort()).toEqual(["s2", "s5"]);
  });

  it("re-run with the same file converges (matched rows just update again)", () => {
    const after: ExistingAccountLite[] = [
      { id: "s1", email: "ada@usc.edu", section_id: "mon_wed", on_roster: true },
      { id: "s6", email: "new@usc.edu", section_id: "mon_wed", on_roster: true },
      { id: "s2", email: "left@usc.edu", section_id: "mon_wed", on_roster: false },
    ];
    const plan = buildImportPlan(rows, after, "mon_wed");
    expect(plan.toAdd).toEqual([]);
    expect(plan.toUpdate.map((u) => u.account_id).sort()).toEqual(["s1", "s6"]);
    expect(plan.toFlagAbsent).toEqual([]); // s2 already flagged
  });

  it("a roster row pulls a student IN from another section (authoritative move)", () => {
    const plan = buildImportPlan(
      [{ line: 1, name: "Other", email: "other@usc.edu", github_username: null }],
      existing,
      "mon_wed"
    );
    expect(plan.toUpdate).toEqual([
      { row: { line: 1, name: "Other", email: "other@usc.edu", github_username: null }, account_id: "s3" },
    ]);
  });
});

describe("toCsv", () => {
  it("renders headers + escaped cells", () => {
    const csv = toCsv(
      [
        { header: "name", get: (r: { n: string }) => r.n },
        { header: "note", get: () => 'say "hi", ok' },
      ],
      [{ n: "Lovelace, Ada" }]
    );
    expect(csv).toBe('name,note\n"Lovelace, Ada","say ""hi"", ok"\n');
  });

  it("neutralizes formula injection in student-controlled cells (core escapeCsv)", () => {
    const csv = toCsv(
      [{ header: "name", get: (r: { n: string }) => r.n }],
      [{ n: '=HYPERLINK("https://evil","x")' }]
    );
    // The would-be formula is prefixed with a quote (and RFC-4180 quoted).
    expect(csv.split("\n")[1].startsWith("\"'=")).toBe(true);
  });
});
