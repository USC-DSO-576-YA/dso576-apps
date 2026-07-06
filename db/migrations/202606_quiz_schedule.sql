-- =============================================================================
-- quiz_schedule  (DSO 576 Practice Quiz)  — DB-backed, admin-editable advance schedule
-- =============================================================================
-- !!! SUPERSEDED by db/migrations/202609_multi_instructor.sql — DO NOT REPLAY AS-IS.
-- The multi-instructor migration RE-KEYS quiz_schedule to
-- (instructor_id, meeting_days, quiz_number, quiz_date) and DROPS this file's v1
-- (section_id, quiz_number, advance_at) shape (§2.3). This file is retained ONLY
-- for fresh-DB ordering (it runs before 202609, which then re-keys). To keep a full
-- migration replay valid AFTER the re-key, the legacy seed below is GUARDED so it
-- only runs while the old `advance_at` column still exists — a no-op post-re-key
-- (the CREATE is `if not exists`; the INSERT is wrapped in a column-existence guard).
-- The re-keyed schedule is seeded from data/quiz_schedule.csv by scripts/seed_core.py.
--
-- Moves the quiz advance schedule out of the hardcoded src/data/schedule.ts and
-- into the database, so the instructor can edit switch points from the admin UI
-- (no redeploy). The cron (api/cron/advance-sections) reads these rows.
--
-- Model:
--   * One row per (section_id, quiz_number). `advance_at` is the Pacific
--     WALL-CLOCK string "YYYY-MM-DDTHH:MM" — same format & DST-safe
--     lexicographic-compare semantics as schedule.ts. (Stored as text on
--     purpose; no UTC-offset math, the Nov 1 2026 fall-back never shifts a point.)
--   * If the table is empty for a section the app falls back to the code SCHEDULE
--     constant, so nothing breaks before/around this migration.
--
-- Seed values below are transcribed verbatim from web/src/data/schedule.ts
-- (mon_wed + tue_thu, all 13 each). `on conflict ... do nothing` => re-runnable.
-- Idempotent: safe to run repeatedly.
-- =============================================================================

begin;

create table if not exists quiz_schedule (
  section_id  text not null references sections(id) on delete cascade,
  quiz_number int  not null,
  advance_at  text not null,                       -- Pacific wall-clock "YYYY-MM-DDTHH:MM"
  updated_at  timestamptz not null default now(),
  primary key (section_id, quiz_number)
);

-- RLS: enable, NO policies => deny-all (service-role / direct postgres bypass).
alter table quiz_schedule enable row level security;

-- Seed from schedule.ts (verbatim). GUARDED: only runs while the legacy
-- `advance_at` column still exists (i.e. before 202609 re-keys the table), so a
-- full replay against a re-keyed DB is a no-op instead of an error. The INSERT is
-- reached only when the guard passes, so plpgsql never plans it against the new
-- shape. Re-running while the old shape exists is a no-op for existing rows.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'quiz_schedule' and column_name = 'advance_at'
  ) then
    insert into quiz_schedule (section_id, quiz_number, advance_at) values
      ('mon_wed',  1, '2026-08-31T12:30'),
      ('mon_wed',  2, '2026-09-09T12:30'),
      ('mon_wed',  3, '2026-09-14T12:30'),
      ('mon_wed',  4, '2026-09-21T12:30'),
      ('mon_wed',  5, '2026-09-28T12:30'),
      ('mon_wed',  6, '2026-10-05T12:30'),
      ('mon_wed',  7, '2026-10-12T12:30'),
      ('mon_wed',  8, '2026-10-19T12:30'),
      ('mon_wed',  9, '2026-10-26T12:30'),
      ('mon_wed', 10, '2026-11-02T12:30'),
      ('mon_wed', 11, '2026-11-09T12:30'),
      ('mon_wed', 12, '2026-11-16T12:30'),
      ('mon_wed', 13, '2026-11-30T12:30'),
      ('tue_thu',  1, '2026-09-01T09:30'),
      ('tue_thu',  2, '2026-09-08T09:30'),
      ('tue_thu',  3, '2026-09-15T09:30'),
      ('tue_thu',  4, '2026-09-22T09:30'),
      ('tue_thu',  5, '2026-09-29T09:30'),
      ('tue_thu',  6, '2026-10-06T09:30'),
      ('tue_thu',  7, '2026-10-13T09:30'),
      ('tue_thu',  8, '2026-10-20T09:30'),
      ('tue_thu',  9, '2026-10-27T09:30'),
      ('tue_thu', 10, '2026-11-03T09:30'),
      ('tue_thu', 11, '2026-11-10T09:30'),
      ('tue_thu', 12, '2026-11-17T09:30'),
      ('tue_thu', 13, '2026-12-01T09:30')
    on conflict (section_id, quiz_number) do nothing;
  end if;
end $$;

commit;
