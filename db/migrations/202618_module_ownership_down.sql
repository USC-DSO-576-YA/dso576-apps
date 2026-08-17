-- =============================================================================
-- 202618_module_ownership_down.sql — reverse 202618_module_ownership.sql
--
-- Restores GLOBAL quiz_number uniqueness and drops modules.instructor_id.
--
-- WILL FAIL BY DESIGN if any instructor override has been seeded: restoring
-- modules_quiz_number_uniq (quiz_number) cannot succeed while two rows share a
-- quiz number. That is the correct failure — dropping instructor_id while
-- overrides exist would silently orphan a whole bank AND leave sections
-- pointing (via current_module_id) at a module the resolution rule can no
-- longer explain. To roll back deliberately, first retire and delete the
-- override modules, or repoint their sections at the shared rows:
--
--   -- inspect what blocks the rollback:
--   select instructor_id, quiz_number, slug from modules
--    where instructor_id is not null order by instructor_id, quiz_number;
--
--   -- repoint any section sitting on an override back to the shared row:
--   update sections s set current_module_id = (
--     select m2.id from modules m2
--      where m2.instructor_id is null
--        and m2.quiz_number = (select m.quiz_number from modules m
--                               where m.id = s.current_module_id))
--    where s.current_module_id in (select id from modules
--                                   where instructor_id is not null);
--
-- Question rows under an override are NOT deleted here: `questions` cascades
-- from `modules`, so deleting an override module would cascade-delete its
-- questions and therefore any attempt_items referencing them — the repo-root
-- CLAUDE.md invariant forbids that. Retire the bank instead
-- (seed_questions.py --replace-bank) and leave the module row in place.
-- =============================================================================

begin;

drop index if exists modules_owner_quiz_uniq;

-- Fails loudly if overrides still exist (see the header).
create unique index if not exists modules_quiz_number_uniq
  on modules (quiz_number);

alter table modules drop column if exists instructor_id;

commit;
