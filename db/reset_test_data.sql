-- Phase-10 test-data reset (CONSOLIDATION_PLAN.md §10.10) — run ONCE before
-- term against the shared DB, AFTER 202610_consolidation.sql is applied.
-- KEEPS: instructors, sections, modules/questions (quizzes), quiz_schedule,
--        DEBUG-section students (+ their codes), eval_cache, cron_health.
-- DELETES: all non-debug students (cascades: access_codes, attempts →
--          attempt_items, icw_submissions, cw_repos, student_profiles,
--          student_checkins), all icw_sessions (test sessions; cascades any
--          remaining submissions), quiz_change_log test entries, and
--          non-debug attempts left by debug-section students are KEPT
--          (attempts cascade only with their student).
begin;

delete from icw_sessions;                    -- test live-question sessions

delete from students
 where section_id is distinct from 'debug';  -- cascades all student children

delete from quiz_change_log;                 -- test-time change history

commit;

-- Post-checks (run after):
--   select count(*) from students;                       -- only debug students
--   select count(*) from icw_sessions;                   -- 0
--   select count(*) from attempts a
--     join students s on s.id = a.student_id
--    where s.section_id is distinct from 'debug';        -- 0
