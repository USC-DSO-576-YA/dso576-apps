-- =============================================================================
-- 202617_question_retirement_down.sql — reverse 202617_question_retirement.sql
-- Drops questions.retired_on. NOTE: the up-migration is pure DDL but the
-- seeder's --replace-bank mode WRITES through this column (stamping
-- retired_on and rewriting `source` to zz-retired-<YYYYMMDD>-<id8>/<source>);
-- dropping the column after a replace-bank run leaves those archived rows
-- ACTIVE again under their prefixed sources — un-archive them (or re-run the
-- cutover) before relying on pool contents. export_responses never referenced
-- the column, so no view rebuild is needed.
-- =============================================================================
begin;

alter table questions drop column if exists retired_on;

commit;
