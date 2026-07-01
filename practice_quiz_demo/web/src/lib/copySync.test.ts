import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

// Copy-sync guard (MIGRATION_PLAN §3.4). Several helpers are HAND-COPIED across
// the three apps; if the copies silently drift, cross-app SSO breaks (the handoff
// sign/verify MUST agree byte-for-byte for a token minted in one app to verify in
// another) and the nav goes out of sync. This test reads the SIBLING apps via
// relative paths from the quiz app, NORMALIZES (strips comments + all whitespace),
// then asserts the truly-shared bodies are byte-identical.
//
// EXCLUDED: auth.ts — intentionally divergent (cookie names + TTLs differ per app).

const here = dirname(fileURLToPath(import.meta.url)); // practice_quiz_demo/web/src/lib
const REPO_ROOT = resolve(here, "../../../.."); // repo (worktree) root

const QUIZ_COOKIES = resolve(here, "cookies.ts");
const ICW_COOKIES = resolve(REPO_ROOT, "in_class_work_app/web/src/lib/cookies.ts");

const QUIZ_APPS = resolve(here, "courseApps.ts");
const ICW_APPS = resolve(REPO_ROOT, "in_class_work_app/web/src/lib/courseApps.ts");
const SITE_APPS = resolve(REPO_ROOT, "course_website/content/site.ts");

const QUIZ_SSO = resolve(here, "sso.ts");
const ICW_SSO = resolve(REPO_ROOT, "in_class_work_app/web/src/lib/sso.ts");

function read(path: string): string {
  return readFileSync(path, "utf8");
}

/**
 * Strip line (`//`) and block comments WITHOUT corrupting string literals — the
 * COURSE_APPS URLs contain `//`, so a naive strip would eat them. Walks char by
 * char, tracking string/comment state.
 */
function stripComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  let str: string | null = null; // active string delimiter, or null
  while (i < n) {
    const c = src[i];
    const c2 = i + 1 < n ? src[i + 1] : "";
    if (str) {
      out += c;
      if (c === "\\") {
        // copy the escaped char verbatim
        if (i + 1 < n) out += src[i + 1];
        i += 2;
        continue;
      }
      if (c === str) str = null;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      str = c;
      out += c;
      i += 1;
      continue;
    }
    if (c === "/" && c2 === "/") {
      while (i < n && src[i] !== "\n") i += 1;
      continue;
    }
    if (c === "/" && c2 === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/** Normalize a code fragment for byte-equality: strip comments, then all whitespace. */
function normalize(src: string): string {
  return stripComments(src).replace(/\s+/g, "");
}

/** Find the index of the matching closer for the opener at `open`. */
function matchBracket(src: string, open: number, openCh: string, closeCh: string): number {
  let depth = 0;
  let str: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (str) {
      if (c === "\\") {
        i += 1;
        continue;
      }
      if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      str = c;
      continue;
    }
    if (c === openCh) depth += 1;
    else if (c === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error(`unbalanced ${openCh}${closeCh} starting at ${open}`);
}

/** Extract a top-level `export function NAME(...) {...}` including its body. */
function extractFunction(src: string, name: string): string {
  const re = new RegExp(`export\\s+function\\s+${name}\\b`);
  const m = re.exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  const start = m.index;
  const brace = src.indexOf("{", start);
  if (brace < 0) throw new Error(`no body brace for ${name}`);
  const end = matchBracket(src, brace, "{", "}");
  return src.slice(start, end + 1);
}

/** Extract the `NAME = [ ... ]` array literal by content (filename-agnostic). */
function extractArrayLiteral(src: string, name: string): string {
  const re = new RegExp(`${name}\\s*=\\s*\\[`);
  const m = re.exec(src);
  if (!m) throw new Error(`array literal ${name} not found`);
  const bracket = src.indexOf("[", m.index);
  const end = matchBracket(src, bracket, "[", "]");
  return src.slice(bracket, end + 1);
}

describe("copy-sync guard: shared cookies.ts helpers (quiz vs in-class)", () => {
  const quiz = read(QUIZ_COOKIES);
  const icw = read(ICW_COOKIES);

  // The handoff sign/verify pair is load-bearing for cross-app SSO: a token
  // minted in one app must verify in the other, so these MUST be identical.
  const SHARED_FNS = ["sign", "verify", "safeEqual", "signHandoff", "verifyHandoff"];

  for (const fn of SHARED_FNS) {
    it(`${fn}() is byte-identical across the two apps`, () => {
      const a = normalize(extractFunction(quiz, fn));
      const b = normalize(extractFunction(icw, fn));
      expect(a).toBe(b);
    });
  }
});

describe("copy-sync guard: shared sso.ts helpers (quiz vs in-class)", () => {
  const quiz = read(QUIZ_SSO);
  const icw = read(ICW_SSO);

  // sso.ts is app-agnostic (currentKey is a param) and MUST stay byte-identical:
  // validReturnOrigin is the open-redirect guard both /api/sso-offer routes rely
  // on, and trySilentSSO holds the loop-guard invariant (flag set BEFORE redirect).
  const SHARED_FNS = ["validReturnOrigin", "trySilentSSO", "clearSsoTried", "stripSsoNoneParam"];

  for (const fn of SHARED_FNS) {
    it(`${fn}() is byte-identical across the two apps`, () => {
      const a = normalize(extractFunction(quiz, fn));
      const b = normalize(extractFunction(icw, fn));
      expect(a).toBe(b);
    });
  }
});

describe("copy-sync guard: COURSE_APPS literal (all three apps)", () => {
  it("is byte-identical across quiz, in-class, and the setup site", () => {
    const quiz = normalize(extractArrayLiteral(read(QUIZ_APPS), "COURSE_APPS"));
    const icw = normalize(extractArrayLiteral(read(ICW_APPS), "COURSE_APPS"));
    const site = normalize(extractArrayLiteral(read(SITE_APPS), "COURSE_APPS"));
    expect(quiz).toBe(icw);
    expect(quiz).toBe(site);
  });
});
