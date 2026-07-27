import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Access-code exposure scan (review-gate T3, static half): the raw code lives
// in access_codes, and ONLY the sanctioned core modules may touch that table —
// identity.ts (login resolution + minting) and accounts.ts (admin reveal /
// re-mint — the ONLY surface that ever displays a code, masked-with-Reveal in
// the admin console). No route source, component, or other lib file may query
// it directly, so a new "convenient" code read can't sneak past review — this
// structurally keeps raw codes out of every list payload (roster/at-risk
// export, session CSV, monitor), which select only the has_code boolean, AND
// off the student surface entirely (the app never shows a student their code).

const SRC_DIR = path.join(__dirname, "..", "..");

const SANCTIONED = new Set(["lib/core/identity.ts", "lib/core/accounts.ts"]);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("access_codes exposure (static scan)", () => {
  it("only the sanctioned core modules reference the access_codes table", () => {
    const offenders = walk(SRC_DIR)
      .filter((f) => fs.readFileSync(f, "utf8").includes("access_codes"))
      .map((f) => path.relative(SRC_DIR, f).split(path.sep).join("/"))
      .filter((rel) => !SANCTIONED.has(rel));
    expect(offenders).toEqual([]);
  });

  it("the sanctioned modules still exist (the allowlist doesn't rot)", () => {
    for (const rel of SANCTIONED) {
      expect(fs.existsSync(path.join(SRC_DIR, rel)), rel).toBe(true);
    }
  });
});
