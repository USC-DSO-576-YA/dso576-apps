# Shared / cross-app — progress log

Append-only, newest on top. See `../README.md` for the entry format.

<!-- ## YYYY-MM-DD — Short title
- What changed and why.
- Files: apps/shared/...
- Backlog: closes "<title>" -->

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
