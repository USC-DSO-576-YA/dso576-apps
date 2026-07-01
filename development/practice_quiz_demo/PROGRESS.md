# practice_quiz_demo — progress log

Append-only, newest on top. See `../README.md` for the entry format.

## 2026-06-30 — Cross-app SSO: resolve-code by access_code_id
- `/api/resolve-code` now accepts `{ code }` OR `{ access_code_id }` (same
  `{access_code_id, student_id, section_id}` shape out; 404 on unknown). The
  in-class `/sso` hand-off carries only the access_code_id, so it could not
  resolve a section before this.
- Added `resolveStudentById()` in `lib/attempt.ts` (mirrors resolveStudentByCode,
  keyed by access_codes.id) + `lib/attempt.test.ts` (3 unit tests, supabase stubbed).
- Verified quiz StudentApp already auto-resumes an SSO session: mount calls
  `loadAttempt()` → `GET /api/attempt` (cookie-backed) before any pq_code fallback,
  so a valid pq_session loads the quiz with no code entry. No change needed there.
- Files: practice_quiz_demo/web/src/app/api/resolve-code/route.ts,
  practice_quiz_demo/web/src/lib/attempt.ts, .../lib/attempt.test.ts

## 2026-06-30 — Multi-instructor migration Phase 2 (quiz app code)

- Implemented the quiz-app code from `development/shared/MIGRATION_PLAN.md`
  §3.2/§3.4/§5/§5b (branch `feat/quiz/mi`). Reads DB only; no live-DB writes.
- **Data-driven sections:** new `src/lib/sections.ts` (`loadRealSections()`,
  `loadInstructors()`, `isInScope`/`sectionsInScope` scope helpers, `AdminScope`).
  Dropped the `RealSectionId` section-id union + `REAL_SECTIONS`; section ids are
  now `string`. Kept `MeetingDays = "mon_wed"|"tue_thu"` (schedule key only) in
  `src/data/schedule.ts` (`SCHEDULE`/`resolveActiveQuiz` retained as empty-DB
  fallback). Updated every call site (schedule.ts, schedule-db.ts, admin.ts,
  AdminApp.tsx dropdowns, api/admin/{roster,students,sections,schedule,download,
  progress,codes}).
- **Decoupled schedule:** `schedule-db.ts` reads the re-keyed `quiz_schedule` by
  `(instructor_id, meeting_days)` and composes `advance_at = quiz_date @
  section.meeting_time` (per-section), keyed by section id; SAFE fallback (skips a
  section with no track — never indexes undefined). `advanceSectionsBySchedule`
  loops `loadRealSections()`.
- **New HTTP contracts (consumed by the other two apps):** `GET /api/sections`,
  `POST /api/resolve-code`, `POST /api/ensure-code`, `GET /api/handoff`, `/sso`.
- **Super-admin + per-instructor scope (D2):** login reads `{username,password}`
  → scope `all`/`ps`/`ya`; cookie payload `{scope}`; `readAdmin` returns
  `{scope}|null`. Every admin route scopes its queries; section-targeted writes
  403 out of scope. Added a username field to the admin login form.
- **Enrollment toggle:** `POST /api/admin/enrollment {target,open}` (single id or
  `'in_scope'` wildcard), scoped + reversible, plus admin UI panel.
- **quiz_change_log** written at the single `setSectionQuiz` choke point
  (`"trigger"` quoted; covers manual + cron); **cron_health** upserted at the end
  of a successful advance-sections run.
- **Cross-app SSO (§3.4):** `signHandoff`/`verifyHandoff` in `cookies.ts`
  (`kind:"handoff"`, 60s, shared `SESSION_SECRET`); `/api/handoff` mints a fresh
  token; `/sso` verifies + sets `pq_session` + 302 to home with `sso` stripped;
  `CourseNav` (now a client component) intercepts cross-app clicks → fetch
  `/api/handoff` → navigate to `<app>/sso?sso=<token>` (fallback: plain nav).
- **Cron:** `web/vercel.json` now 7 every-day once-daily entries (`0 16..22 * *
  *`) — Hobby-legal, holiday/DST robust.
- **Schedule write path dropped** (`POST /api/admin/schedule` gone); schedule
  view is read-only; the `ScheduleEditor` datetime inputs/Save were removed.
- **Tests:** hand-off round-trip/≤60s/tamper/kind-guard (cookies.test.ts), admin
  scope (sections.test.ts), advance_at composition across the Nov 1 2026 DST
  fall-back + per-section behavior, and a self-contained `data/quiz_schedule.csv`
  ↔ seed guard (schedule.test.ts; dropped the build_syllabi cross-repo block).
- Validated: `npm run build` OK; vitest 75 pass / 1 skip.

## 2026-06-30 — Multi-instructor migration Phase 1 (shared DB foundation)

- Implemented the DB/data/scripts foundation from `development/shared/MIGRATION_PLAN.md`
  §1/§2/§4/§8 step 1. No app code, no live-DB writes (files + local validation only).
- New idempotent, FK-safe migration `db/migrations/202609_multi_instructor.sql`:
  creates `instructors` (seeds ps/ya), extends `sections`
  (instructor_id/meeting_days/meeting_time/section_number/enrollment_open + backfill
  + ya_a/ya_b/ya_c insert), re-keys `quiz_schedule` to
  (instructor_id, meeting_days, quiz_number, quiz_date) — dropping the v1 shape and
  any `quiz_calendar` (guarded so re-runs don't drop live data), adds
  `cron_health` + `quiz_change_log`, adds `students.on_roster`, and sets
  `export_responses` to `security_invoker=on`. Every new table has RLS enabled
  (deny-all, no policies).
- Updated canonical `db/schema.sql` to match the new shape (additive/idempotent).
- Neutralized `db/migrations/202606_quiz_schedule.sql`: legacy INSERT wrapped in a
  column-existence guard + header note (superseded, must not be replayed as-is).
- Data files (source of truth, §4): `data/instructors.json`, `data/sections.json`
  (6 sections incl debug), `data/quiz_schedule.csv` (39 rows; ya/mon_wed = copy of
  ps/mon_wed dates).
- Scripts: `scripts/seed_core.py` (idempotent FK-safe upsert, no silent deletes,
  enrollment_open insert-only unless `--write-enrollment-open`, `--dry-run` needs no
  DB) and `scripts/check_rls.py` (asserts RLS on every public base table; `--dry`).
- Validated: `npm run build` passes; `vitest run` 55 pass / 3 skip; both scripts
  `py_compile` + `--dry-run`/`--dry` OK; CSV = 39 rows + header; ya/mon_wed dates
  equal ps/mon_wed.
- Files: practice_quiz_demo/{db/migrations/202609_multi_instructor.sql,
  db/migrations/202606_quiz_schedule.sql, db/migrations/202608_practice_v2.sql,
  db/schema.sql, data/*.json, data/quiz_schedule.csv,
  scripts/seed_core.py, scripts/check_rls.py}

<!-- ## YYYY-MM-DD — Short title
- What changed and why.
- Files: apps/practice_quiz_demo/...
- Backlog: closes "<title>" -->
