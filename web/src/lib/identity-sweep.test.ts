import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Identity sweep (FERPA de-identification plan §7.5): a static scan over the
// web/src source tree that FAILS if any identity-era token creeps back into
// CODE. The app is pseudonymous — an account is a HANDLE + secret CODE, and no
// name / email / GitHub username / roster / enrollment concept exists anymore
// (plan §2). This is the regression backstop: waves 1–5 removed the columns and
// the code; this test keeps a "convenient" reference from sneaking past review.
//
// Two checks:
//   1. HARD tokens — the identity-era identifiers/tables/regexes — banned
//      outright anywhere in non-comment code.
//   2. `name` / `email` as a DB COLUMN reference — banned only inside SELECT
//      column strings (the pragmatic surface where a real column would leak),
//      with a path allowlist for the legitimately-remaining ones (the
//      `instructors` table is NOT account-linked — instructor identity is
//      allowed, plan §7 allowlist `instructors.*`).
//
// Comments are stripped before matching (a token named in an explanatory
// comment — "enrollment_open is gone" — is documentation, not a live reference).

const SRC_DIR = path.join(__dirname, "..");

// ── 1. Hard identity tokens — never in live code ──────────────────────────
const HARD_BANNED =
  /\b(student_name|studentName|github_username|githubUsername|on_roster|enrollment_open|student_profiles|cw_repos|student_checkins|uscId|USC_EMAIL_RE|GH_RE)\b/;

// ── 2. Files where a bare `name`/`email` in a SELECT string is LEGITIMATE ──
// Each entry needs a justification: the only account-unlinked identity columns.
const NAME_EMAIL_SELECT_ALLOW: Record<string, string> = {
  // The `instructors` table (instructor_name / join `instructors(name, …)` and
  // `loadInstructors` `select("id, name")`) — instructors are staff, not
  // pseudonymous accounts; their name is allowed (plan §7 allowlist).
  "lib/core/sections.ts": "instructors.name (staff, not an account — §7 allowlist)",
};

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "fixtures") continue; // shared spec fixtures — not code
      out.push(...walk(full));
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.(ts|tsx)$/.test(entry.name) // this sweep + all tests are exempt
    ) {
      out.push(full);
    }
  }
  return out;
}

/** Remove /* … *​/ block comments and // line comments so a token named in a
 *  comment (documentation) is not treated as a live reference. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

/** SELECT column strings: the argument literal of `.select("…")` plus the value
 *  of any `*_SELECT` / `*_COLUMNS` constant (the two ways column lists appear). */
function selectColumnStrings(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/\.select\(\s*(["'`])([\s\S]*?)\1/g)) out.push(m[2]);
  for (const m of code.matchAll(/(?:SELECT|COLUMNS)\b[^=\n]*=\s*(["'`])([\s\S]*?)\1/g))
    out.push(m[2]);
  return out;
}

const files = walk(SRC_DIR);

describe("identity sweep — no identity-era tokens in web/src code", () => {
  it("sanity: the walker found the source tree", () => {
    const rels = files.map((f) => path.relative(SRC_DIR, f).split(path.sep).join("/"));
    expect(rels).toContain("lib/core/identity.ts");
    expect(rels).toContain("lib/quiz/attempt.ts");
    expect(rels.length).toBeGreaterThan(50);
  });

  it("no HARD identity token appears in non-comment code", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const code = stripComments(fs.readFileSync(file, "utf8"));
      const m = code.match(HARD_BANNED);
      if (m) {
        offenders.push(`${path.relative(SRC_DIR, file).split(path.sep).join("/")}: "${m[1]}"`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no bare `name`/`email` DB COLUMN in a SELECT string (outside the allowlist)", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const rel = path.relative(SRC_DIR, file).split(path.sep).join("/");
      if (rel in NAME_EMAIL_SELECT_ALLOW) continue;
      const code = stripComments(fs.readFileSync(file, "utf8"));
      for (const cols of selectColumnStrings(code)) {
        if (/\b(name|email)\b/.test(cols)) offenders.push(`${rel}: select "${cols}"`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the name/email allowlist doesn't rot (every allowed file still exists)", () => {
    for (const rel of Object.keys(NAME_EMAIL_SELECT_ALLOW)) {
      expect(fs.existsSync(path.join(SRC_DIR, rel)), rel).toBe(true);
    }
  });
});
