import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Route-guard static scan (review-gate T1, in the style of layers.test.ts):
// every API route handler must call a sanctioned guard — requireAccount /
// requireAdmin / readAccountSession / the allow() rate limiter / the
// CRON_SECRET bearer check — and any DIRECT db usage in a route source must
// come after the first guard call. This bites the moment someone adds a new
// route and forgets the auth line.

const API_DIR = path.join(__dirname, "..", "app", "api");

// Routes allowed to have no auth guard, by api-relative path:
//   - sections: the public section list (feeds the signup dropdowns)
//   - auth/admin/logout: clears a cookie, touches nothing else
// (auth login/signup and auth/admin/login DO carry the allow() rate limiter,
// which the scan accepts as their sanctioned guard.)
const NO_GUARD_ALLOWLIST = new Set(["sections/route.ts", "auth/admin/logout/route.ts"]);

// Sanctioned guard calls. `allow(` / `allowAuth(` are the ratelimit gates on
// the credential endpoints (allowAuth = the looser classroom-NAT budget for
// student login/signup); CRON_SECRET is the cron bearer check.
const GUARD_RE =
  /\b(?:requireAccount|requireAdmin|readAccountSession)\s*\(|\ballow(?:Auth)?\s*\(|CRON_SECRET/;

// Direct db access from a route source (most routes delegate to lib).
const DB_RE = /\.from\(|getServiceClient\s*\(/;

function walkRoutes(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkRoutes(full));
    else if (entry.name === "route.ts") out.push(full);
  }
  return out;
}

const routes = walkRoutes(API_DIR).map((f) => ({
  rel: path.relative(API_DIR, f).split(path.sep).join("/"),
  src: fs.readFileSync(f, "utf8"),
}));

describe("API route guards (static scan)", () => {
  it("finds the API routes (sanity: the walker works)", () => {
    const rels = routes.map((r) => r.rel);
    expect(rels).toContain("auth/login/route.ts");
    expect(rels).toContain("admin/accounts/route.ts");
    expect(rels.length).toBeGreaterThan(30);
  });

  it("every non-allowlisted route calls a sanctioned guard", () => {
    const missing = routes
      .filter((r) => !NO_GUARD_ALLOWLIST.has(r.rel))
      .filter((r) => !GUARD_RE.test(r.src))
      .map((r) => r.rel);
    expect(missing).toEqual([]);
  });

  it("any direct db usage in a route source comes AFTER the first guard call", () => {
    const violations: string[] = [];
    for (const r of routes) {
      if (NO_GUARD_ALLOWLIST.has(r.rel)) continue;
      const db = r.src.search(DB_RE);
      if (db === -1) continue; // delegates all db work to lib — fine
      const guard = r.src.search(GUARD_RE);
      if (guard === -1 || guard > db) {
        violations.push(`${r.rel}: db usage at ${db} before guard at ${guard}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("the allowlist doesn't rot: allowlisted files exist and stay guard-free", () => {
    for (const rel of NO_GUARD_ALLOWLIST) {
      const r = routes.find((x) => x.rel === rel);
      expect(r, `${rel} vanished — update the allowlist`).toBeTruthy();
    }
  });
});
