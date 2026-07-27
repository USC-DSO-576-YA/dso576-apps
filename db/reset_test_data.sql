-- Pre-term test-data reset (CONSOLIDATION_PLAN.md §10.10) — run ONCE before
-- term against the shared DB, AFTER db/migrations/202614_deidentify.sql (the
-- FERPA de-identification cutover) is applied. It filters on
-- accounts.preview_owner (née students.preview_owner) and touches the renamed
-- tables (accounts, account_checkins), so a pre-202614 DB will error out.
--
-- NOTE: post-202614 this script is largely SUPERSEDED by scripts/purge_term.py
-- (the end-of-term purge, added in the same change), which uses the shared
-- de-identification table-set helper (plan §5.5/§7), NULLs preview
-- instructor_note, and re-mints the preview codes. This file remains as the
-- lightweight SQL-only reset (no code re-mint, no note-NULLing) for a fast
-- dev/test wipe between rehearsals; prefer purge_term.py for the real term
-- close-out.
--
-- KEEPS: instructors, sections, modules/questions (quizzes), quiz_schedule,
--        the two preview accounts (+ their codes), eval_cache, cron_health.
-- DELETES: all non-preview accounts (cascades: access_codes, attempts →
--          attempt_items, icw_submissions, account_checkins — student_profiles
--          and cw_repos no longer exist, dropped by 202614), all icw_sessions
--          (test sessions; cascades any remaining submissions), and
--          quiz_change_log test entries.
begin;

delete from icw_sessions;                    -- test live-question sessions

delete from accounts
 where preview_owner is null;                -- cascades all account children

delete from quiz_change_log;                 -- test-time change history

commit;

-- Post-checks (run after):
--   select count(*) from accounts;                       -- 2 (the preview rows)
--   select count(*) from icw_sessions;                   -- 0
--   select count(*) from attempts a
--     join accounts acc on acc.id = a.account_id
--    where acc.preview_owner is null;                    -- 0
