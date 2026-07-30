-- =============================================================================
-- 202617_question_retirement.sql — question retirement on `questions`.
--
-- Why: the bank-replacement path (seed_questions.py --replace-bank) needs a
-- sanctioned way to take a module's whole legacy pool out of circulation
-- WITHOUT deleting rows — `attempt_items.question_id` cascade-deletes from
-- `questions`, so a hard prune destroys account history (the repo-root
-- CLAUDE.md invariant). One new APP-READ column:
--
--   * retired_on — date the row was retired; NULL = active. Retired rows
--                  KEEP their uuid, so attempt_items FKs stay valid and an
--                  old attempt still renders its original content (every
--                  hydration of EXISTING attempt_items joins questions by
--                  id and deliberately does NOT filter on retired_on).
--
-- Only POOL reads — assembling a NEW attempt's pool (persistPool), the
-- sample-settings pool count, participation R denominators, and the offline
-- effective-R count in pull_responses.py — filter `retired_on is null`.
-- The seeder stamps it (--replace-bank retires every active row of a module,
-- prefixing `source` with zz-retired-<YYYYMMDD>-<id8>/ to free the
-- (module_id, source) namespace for the incoming bank); the app never writes
-- it.
--
-- export_responses is deliberately UNTOUCHED: it joins questions by id per
-- attempt_item, so retired questions must keep flowing through it — grading
-- copies and history render what the student actually saw. No filter there.
--
-- Pure DDL, idempotent, NO data-ops (retirement itself is a seeder action,
-- so a fresh dev DB migrates identically).
--
-- De-identification posture: one plain date column on `questions` (a content
-- parent outside the enforced closure); no identity, no clock time — and
-- date-only matches the repo's FERPA timestamp convention anyway.
-- check_rls.py + check_deident.py after.
--
-- applied: 2026-07-29 (prod, via psql; check_rls + check_deident passed) — was: NOT YET
-- =============================================================================

begin;

alter table questions add column if not exists retired_on date;

commit;
