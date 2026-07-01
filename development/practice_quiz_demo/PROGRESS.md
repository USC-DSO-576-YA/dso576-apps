# practice_quiz_demo — progress log

Append-only, newest on top. See `../README.md` for the entry format.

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
