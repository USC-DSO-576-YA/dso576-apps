# Repo prefixes become module slugs (2026-07-21)

Aligns the app's per-module GitHub repo prefixes with the course-contents module
folders (`course_contents/modules/NN-slug`). Previously week 1 used
`01-onboarding` and weeks 2–13 used bare zero-padded numbers (`02`…`13`). Now
every week's prefix is its module slug.

## What changed

- **New source of truth:** `MODULE_SLUGS` (quiz number → slug) in
  `web/src/lib/core/github.ts`. `ONBOARDING_KIND` now derives from it
  (`01-onboard`). `defaultRepoPrefix()` in `web/src/lib/hw/homework.ts` reads it
  (fallback: zero-padded number for out-of-range weeks).
- **Slugs:** `01-onboard, 02-trace, 03-frame, 04-explain, 05-encode, 06-analyze,
  07-connect, 08-architect, 09-audit, 10-test, 11-prove, 12-refactor,
  13-iterate` (module 14 = Rehearse has no quiz/homework).
- **onboarding → onboard** everywhere live: `github.ts`, `homework.ts`
  (default instructions), `roster.ts`, `provision/route.ts`, `db/schema.sql`
  (`cw_repos.kind` default + comments), `web/.env.example`
  (`GITHUB_TEMPLATE_REPO` → `…/01-onboard-template`), `scripts/provision_week.py`
  (now has its own `MODULE_SLUGS`), `scripts/export_students.py` (join literal),
  `docs/DATA_MODEL.md`, `docs/OPERATIONS.md`. Historical `development/log` and
  `development/shared` plans left as-is (dated record).
- **Migration:** `db/migrations/202607_module_slugs.sql` (+ `_down`) — sets the
  `cw_repos.kind` default to `01-onboard` and backfills existing
  `hw_weeks.repo_prefix` / `cw_repos.kind` from old prefixes to slugs.
  **NOT YET APPLIED** to live (marker in the file).
- **Tests:** updated hardcoded expectations/fixtures for the new prefixes
  (github/homework/provision/me/admin-student suites). Custom-prefix fixtures
  (e.g. `03-recursion`, `02-loops`) were intentionally left unchanged.

## Manual / ops follow-ups (live state)

1. Apply `202607_module_slugs.sql` to the live DB, then flip its marker.
2. Set the live `GITHUB_TEMPLATE_REPO` (Vercel env) to `…/01-onboard-template`
   and rename the GitHub template repo `01-onboarding-template` →
   `01-onboard-template` (or point the env at whatever the template is named).
3. For weeks 2–13, create each `NN-slug-template` GitHub repo before that week
   provisions (until then those weeks stay "manual"/no-op — safe).
4. Rename any already-provisioned student repos + update `cw_repos.repo_full_name`
   if real repos exist under old names (pre-term: likely only preview/test data).

## Verification

`npm test` + `npm run build` green (web/). Not verified against live DB (no live
provisioning run in this change's scope).
