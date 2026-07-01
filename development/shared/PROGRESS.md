# Shared / cross-app — progress log

Append-only, newest on top. See `../README.md` for the entry format.

<!-- ## YYYY-MM-DD — Short title
- What changed and why.
- Files: apps/shared/...
- Backlog: closes "<title>" -->

## 2026-07-01 — BUG 1: don't hand off SSO to the login-less Setup site
- Logged-in `CourseNav` (quiz + in-class) appended `/sso?sso=<token>` to EVERY
  cross-app link, but `course_website` (Setup) has no `/sso` route → clicking
  "Setup" from a signed-in app 404'd.
- Added an `sso` boolean to the canonical `COURSE_APPS` literal (byte-identical
  across all three copies): `sso: true` for practice + inclass, `sso: false` for
  setup. Both `CourseNav`s now only fetch `/api/handoff` + append `/sso?sso=` when
  the TARGET entry has `sso === true`; a non-SSO target follows its plain `href`
  (no token, no `/sso`). Modifier/middle-click guard + fetch-failure fallback kept.
- `copySync.test.ts` guard still green (it normalizes then compares the whole
  literal; no extraction change needed).
- Files: practice_quiz_demo/web/src/lib/courseApps.ts,
  in_class_work_app/web/src/lib/courseApps.ts, course_website/content/site.ts,
  both `CourseNav.tsx`.

## 2026-06-30 — Multi-instructor migration (Peng + Yegane)
- Introduced a **shared core** (`instructors`, `sections`, `students`,
  `access_codes`) **owned by the quiz app**, exposed to the other apps over HTTP
  (`/api/sections`, `/api/resolve-code`, `/api/ensure-code`, `/api/handoff`,
  `/sso`) — the in-class app now touches only `icw_*` and reads the core over HTTP.
- Data-driven sections (setup Professor→Section picker), per-instructor +
  super-admin admin scope (`{scope}` cookie), decoupled per-instructor
  `quiz_schedule` (`advance_at` computed at read), two-phase enrollment
  (`enrollment_open`), per-instructor GitHub org provisioning
  (`USC-DSO-576-PS`/`USC-DSO-576-YA`), on-screen access codes (no email), shared
  `data/` + `scripts/` core sync tooling, cross-app SSO via `?sso=` hand-off, and
  a copy-sync guard + CI.
- **Security fix:** every table is now **RLS deny-all**, guarded by
  `practice_quiz_demo/scripts/check_rls.py`.
- Plan: `development/shared/MIGRATION_PLAN.md` (authoritative design; §7 = the
  SHARED.md contract changes reflected here).
- Files: `SHARED.md`, `practice_quiz_demo/CLAUDE.md`, `in_class_work_app/CLAUDE.md`,
  `course_website/CLAUDE.md` (docs); implementation on `feat/multi-instructor/core`.
- Backlog: multi-instructor migration.
