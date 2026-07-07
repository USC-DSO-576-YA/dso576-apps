-- Phase-10 test-data reset (CONSOLIDATION_PLAN.md §10.10) — run ONCE before
-- term against the shared DB, AFTER 202610_consolidation.sql is applied.
-- REQUIRES the migration's PREVIEW piece applied (it filters on
-- students.preview_owner, added by that piece — applied to live 2026-07-07).
-- (Updated for the preview-mode piece: the debug section is gone; the two
-- PREVIEW students — students.preview_owner IS NOT NULL — are the persistent
-- rows to keep now.)
-- KEEPS: instructors, sections, modules/questions (quizzes), quiz_schedule,
--        the two preview students (+ their codes), eval_cache, cron_health.
-- DELETES: all non-preview students (cascades: access_codes, attempts →
--          attempt_items, icw_submissions, cw_repos, student_profiles,
--          student_checkins), all icw_sessions (test sessions; cascades any
--          remaining submissions), and quiz_change_log test entries.
begin;

delete from icw_sessions;                    -- test live-question sessions

delete from students
 where preview_owner is null;                -- cascades all student children

delete from quiz_change_log;                 -- test-time change history

commit;

-- Post-checks (run after):
--   select count(*) from students;                       -- 2 (the preview rows)
--   select count(*) from icw_sessions;                   -- 0
--   select count(*) from attempts a
--     join students s on s.id = a.student_id
--    where s.preview_owner is null;                      -- 0
