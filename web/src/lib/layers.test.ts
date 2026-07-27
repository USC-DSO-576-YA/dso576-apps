import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Layer-boundary guard (plan §4). The lib layout is:
//
//   db.ts, http.ts, auth/            ← foundations
//   core/                            ← identity, sections, maskCode, ratelimit, …
//   quiz/ class/ setup/ hw/ me/      ← feature areas
//
// Rules enforced statically over every source file in src/lib:
//   1. Feature areas import only core + foundations — NEVER each other.
//   2. core NEVER imports a feature area.
//   3. Foundations never import a feature area (auth → core is allowed:
//      requireAccount returns a core AccountIdentity).
//
// The feature dirs don't exist yet in phase 1 — the guard still runs so it
// bites the moment the first cross-feature import appears.

const LIB_DIR = __dirname; // …/web/src/lib
const FEATURE_AREAS = ["quiz", "class", "setup", "hw", "me"] as const;

type Layer = "foundation" | "core" | (typeof FEATURE_AREAS)[number];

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

/** Layer of a file (or extension-less import target) relative to src/lib. */
function layerOf(relPath: string): Layer {
  const parts = relPath.split(path.sep);
  if (parts.length === 1) return "foundation"; // root-level file: db, http, …
  const top = parts[0];
  if (top === "auth") return "foundation";
  if (top === "core") return "core";
  if ((FEATURE_AREAS as readonly string[]).includes(top)) return top as Layer;
  throw new Error(`src/lib/${relPath} is outside the layer map — place it in auth/, core/, or a feature area`);
}

/** All import/export-from specifiers in a source file. */
function importSpecifiers(file: string): string[] {
  const src = fs.readFileSync(file, "utf8");
  const specs: string[] = [];
  const re = /(?:import|export)\s+[^"']*?from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (spec) specs.push(spec);
  }
  return specs;
}

/** Resolve an import to a lib-relative path, or null if it leaves src/lib. */
function resolveToLib(fromFile: string, spec: string): string | null {
  let abs: string;
  if (spec.startsWith("@/lib/")) {
    abs = path.join(LIB_DIR, spec.slice("@/lib/".length));
  } else if (spec.startsWith(".")) {
    abs = path.resolve(path.dirname(fromFile), spec);
  } else {
    return null; // package or non-lib alias
  }
  const rel = path.relative(LIB_DIR, abs);
  if (rel.startsWith("..")) return null; // escaped src/lib
  return rel;
}

const files = walk(LIB_DIR);

describe("lib layer boundaries", () => {
  it("finds the phase-1 foundations + core (sanity: the walker works)", () => {
    const rels = files.map((f) => path.relative(LIB_DIR, f));
    expect(rels).toContain("db.ts");
    expect(rels).toContain("http.ts");
    expect(rels).toContain(path.join("auth", "session.ts"));
    expect(rels).toContain(path.join("core", "identity.ts"));
  });

  it("every lib file sits in a known layer", () => {
    for (const file of files) {
      expect(() => layerOf(path.relative(LIB_DIR, file))).not.toThrow();
    }
  });

  it("feature areas import only core/foundations and NEVER each other", () => {
    const violations: string[] = [];
    for (const file of files) {
      const fromLayer = layerOf(path.relative(LIB_DIR, file));
      if (fromLayer === "foundation" || fromLayer === "core") continue;
      for (const spec of importSpecifiers(file)) {
        const target = resolveToLib(file, spec);
        if (!target) continue;
        const toLayer = layerOf(target);
        if (toLayer !== "foundation" && toLayer !== "core" && toLayer !== fromLayer) {
          violations.push(
            `${path.relative(LIB_DIR, file)} (${fromLayer}) imports ${target} (${toLayer})`
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("core never imports a feature area", () => {
    const violations: string[] = [];
    for (const file of files) {
      if (layerOf(path.relative(LIB_DIR, file)) !== "core") continue;
      for (const spec of importSpecifiers(file)) {
        const target = resolveToLib(file, spec);
        if (!target) continue;
        const toLayer = layerOf(target);
        if (toLayer !== "foundation" && toLayer !== "core") {
          violations.push(`${path.relative(LIB_DIR, file)} imports ${target} (${toLayer})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("foundations never import a feature area", () => {
    const violations: string[] = [];
    for (const file of files) {
      if (layerOf(path.relative(LIB_DIR, file)) !== "foundation") continue;
      for (const spec of importSpecifiers(file)) {
        const target = resolveToLib(file, spec);
        if (!target) continue;
        const toLayer = layerOf(target);
        if (toLayer !== "foundation" && toLayer !== "core") {
          violations.push(`${path.relative(LIB_DIR, file)} imports ${target} (${toLayer})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
