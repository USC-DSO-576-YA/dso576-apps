# GitHub provisioning robustness (2026-07-07)

Batch of reviewed fixes ahead of week-1 load. All in `web/` + docs.

1. **Retry/backoff** — `core/github.ts` gained an internal `githubFetch`
   wrapper (all GitHub REST calls route through it): up to 2 retries with
   ~1–3s jittered backoff on 429 / 5xx / network errors / 403 rate limits
   (Retry-After honored, capped at 6s per wait — ≤ ~12s added worst case).
   401/404/422 and plain-permission 403s fail immediately.
2. **Wrong-org fallback is dead** — `resolveOrgForSection` now THROWS a
   descriptive error (no section / unknown section / no instructor /
   instructor without `github_org` / query failure) instead of silently
   defaulting to `GITHUB_REPO_OWNER`. `provisionRepo` records it as a
   cw_repos error row (new machine code `org_error`); the roster ⚠ tooltip
   now carries `cw_repos.error` (new `repo_error` field in the roster
   payload — admin-facing only). `GITHUB_REPO_OWNER` is now effectively dead
   for provisioning; it survives only as `repoOwner()`'s deliberate default
   for `expectedRepo` display and was left in env plumbing (flagged for a
   separate removal decision).
3. **Username input normalization** — `identity.normalizeGithub` now also
   extracts the username from a pasted github.com profile URL (scheme/www/
   trailing slash/query tolerated) before the existing trim + `@`-strip;
   GH_RE still validates. Applies to signup, admin PATCH, CSV import, and
   email+GitHub sign-in automatically. bad_github copy in SignInCard /
   AccountStep / RosterTab now says "just your username, e.g. octocat — not
   an email or URL".
4. **Username-change repair** — `roster.updateStudent` detects an ACTUAL
   github_username change (case-insensitive; first link and case-only fixes
   excluded) and calls new `github.repairReposForUsernameChange`: flips
   'invited' cw_repos rows to error ("github username changed from X —
   re-provision") and best-effort revokes the old account (cancel pending
   repo invitations, remove collaborator) via new `revokeRepoAccess`.
   GitHub failures never block the roster edit.
5. **Section-move confirm** — RosterTab edit row now requires an inline
   two-click confirmation (no window.confirm) listing the real side effects
   (participation recompute, quiz schedule, repo stays in old org);
   `SECTION_MOVE_WARNING` exported + pinned by test.
6. **Docs** — OPERATIONS.md: new "GitHub provisioning troubleshooting"
   subsection under §3 (error rows, username-changed flow, pre-term smoke
   check, section-move side effects) + §4 upkeep bullet updated.

Setup `/api/setup/provision` GET treats an unresolvable org as "no expected
repo" (org/expected null, still 200) — never a 500 for sectionless students.

Tests: github.test.ts (37, incl. retry suite with fake timers + repair),
new roster.github-change.test.ts (5), roster/identity test additions (URL
normalization), provision route additions (org_error + sectionless GET),
new RosterTab.test.ts (warning contract). `npm test` 547 passed / 58 files;
`npm run build` green. Not verified against live (no dev server / live DB in
this change's scope) — provisioning path is fully covered by mocked suites.
