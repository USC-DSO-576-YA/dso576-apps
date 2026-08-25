import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Components-layer guard — the sibling of src/lib/layers.test.ts. The layout:
//
//   shared/                                ← cross-area UI + hooks
//   quiz/ class/ admin/ me/ hw/ setup/ learn/ ← feature dirs (one per area)
//
// Rules enforced statically over every source file in src/components:
//   1. Every component file sits in a known dir (a feature dir or shared/).
//   2. Feature dirs import only shared/, non-component code (src/lib,
//      src/content, packages), and their OWN dir — NEVER another feature dir.
//   3. shared/ never imports a feature dir.
//
// Cross-area UI belongs in shared/ (that is how CheckinNudge, QuestionField,
// formatWhen and the hooks got there); cross-area DATA composition belongs in
// routes (see the lib guard).

const COMPONENTS_DIR = __dirname; // …/web/src/components
const FEATURE_DIRS = ["quiz", "class", "admin", "me", "hw", "setup", "learn"] as const;

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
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

/** Top-level dir of a components-relative path ("admin/accounts/x.ts" → "admin"). */
function dirOf(relPath: string): string {
  const top = relPath.split(path.sep)[0];
  if (top === "shared" || (FEATURE_DIRS as readonly string[]).includes(top)) return top;
  throw new Error(
    `src/components/${relPath} is outside the layer map — place it in shared/ or a feature dir`
  );
}

/** All import/export-from specifiers in a source file. */
function importSpecifiers(file: string): string[] {
  const src = fs.readFileSync(file, "utf8");
  const specs: string[] = [];
  const re =
    /(?:import|export)\s+[^"']*?from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (spec) specs.push(spec);
  }
  return specs;
}

/** Resolve an import to a components-relative path, or null if it leaves src/components. */
function resolveToComponents(fromFile: string, spec: string): string | null {
  let abs: string;
  if (spec.startsWith("@/components/")) {
    abs = path.join(COMPONENTS_DIR, spec.slice("@/components/".length));
  } else if (spec.startsWith(".")) {
    abs = path.resolve(path.dirname(fromFile), spec);
  } else {
    return null; // package, @/lib, @/content, … — not a component import
  }
  const rel = path.relative(COMPONENTS_DIR, abs);
  if (rel.startsWith("..")) return null; // escaped src/components
  return rel;
}

const files = walk(COMPONENTS_DIR);

describe("components layer boundaries", () => {
  it("finds the expected dirs (sanity: the walker works)", () => {
    const rels = files.map((f) => path.relative(COMPONENTS_DIR, f));
    expect(rels).toContain(path.join("shared", "useApiGet.ts"));
    expect(rels).toContain(path.join("quiz", "QuizApp.tsx"));
    expect(rels).toContain(path.join("admin", "LiveClassTab.tsx"));
  });

  it("every component file sits in a known dir", () => {
    for (const file of files) {
      expect(() => dirOf(path.relative(COMPONENTS_DIR, file))).not.toThrow();
    }
  });

  it("feature dirs import only shared/ and their own dir — NEVER each other", () => {
    const violations: string[] = [];
    for (const file of files) {
      const fromDir = dirOf(path.relative(COMPONENTS_DIR, file));
      if (fromDir === "shared") continue;
      for (const spec of importSpecifiers(file)) {
        const target = resolveToComponents(file, spec);
        if (!target) continue;
        const toDir = dirOf(target);
        if (toDir !== "shared" && toDir !== fromDir) {
          violations.push(
            `${path.relative(COMPONENTS_DIR, file)} (${fromDir}) imports ${target} (${toDir})`
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("shared/ never imports a feature dir", () => {
    const violations: string[] = [];
    for (const file of files) {
      if (dirOf(path.relative(COMPONENTS_DIR, file)) !== "shared") continue;
      for (const spec of importSpecifiers(file)) {
        const target = resolveToComponents(file, spec);
        if (!target) continue;
        const toDir = dirOf(target);
        if (toDir !== "shared") {
          violations.push(`${path.relative(COMPONENTS_DIR, file)} imports ${target} (${toDir})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
