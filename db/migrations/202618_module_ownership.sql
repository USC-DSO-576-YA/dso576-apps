-- =============================================================================
-- 202618_module_ownership.sql — per-instructor quiz variants on `modules`.
--
-- Why: co-instructors need their OWN practice-quiz content for the same quiz
-- number. Until now `modules` had no owner and quiz_number was GLOBALLY unique
-- (modules_quiz_number_uniq), so "Quiz 5" was one row the whole course shared.
-- This adds the owner dimension:
--
--   * instructor_id — FK to instructors(id). NULL = SHARED/DEFAULT content
--                     (the 13 existing rows, authored in this repo's data/).
--                     Non-null = that instructor's OVERRIDE for the quiz.
--
-- Resolution rule (lib/quiz/modules.ts resolveModuleForSection): a section
-- prefers the module owned by ITS instructor, and falls back to the shared
-- (NULL) row when that instructor has authored no override for the number.
-- This deliberately mirrors core/sections.ts canActOnSection, which already
-- reads "owned by the caller OR shared (instructor_id IS NULL)" — same tiering,
-- same words. It also makes rollout incremental: an instructor can override
-- quiz 1 and 2 and inherit 3..13 with no blank weeks at class time.
--
-- Uniqueness swap:
--   DROP modules_quiz_number_uniq   (quiz_number)                -- global
--   ADD  modules_owner_quiz_uniq    (instructor_id, quiz_number)  -- per owner
--        ... NULLS NOT DISTINCT (PG15+): without it two NULL-owner rows could
--        BOTH claim quiz 5, since unique indexes treat NULLs as distinct by
--        default — the shared tier must stay exactly one row per number.
--        Column order (instructor_id, quiz_number) is planner-usable for the
--        owned lookup AND the `instructor_id is null` fallback lookup.
--
-- `slug` stays GLOBALLY unique (modules_slug_key, untouched): slugs already
-- differ across owners by convention (quiz-01 shared, ya-quiz-01 override), so
-- global slug uniqueness costs nothing and keeps seed_questions.py's
-- `on conflict (slug)` upsert working unchanged. A seeder run that aims an
-- override at a slug another owner holds fails LOUDLY on the unique index
-- rather than silently rewriting someone else's bank.
--
-- Pure DDL + one backfill-free column. The 13 existing rows keep
-- instructor_id = NULL, so they become the shared tier with NO data touched
-- and NO app behaviour change while only one row per quiz_number exists.
-- Forward-compatible ordering: this can be applied BEFORE the app code that
-- reads instructor_id ships, because the old `.eq("quiz_number", N)` lookup
-- still matches exactly one row until an override is seeded.
--
-- De-identification posture: `instructors` is the ONE identity-bearing table
-- (allowlisted in check_deident.py) and this is only an FK to it — no identity
-- and no clock time reaches `modules`, which sits outside the enforced
-- inbound-FK closure of `accounts` anyway.
-- check_rls.py + check_deident.py after.
--
-- applied: 2026-08-17 (prod, via psql; verified modules_owner_quiz_uniq is
--   NULLS NOT DISTINCT and all 13 pre-existing rows carry instructor_id NULL)
-- =============================================================================

begin;

alter table modules
  add column if not exists instructor_id text references instructors(id);

comment on column modules.instructor_id is
  'Owning instructor; NULL = shared/default content authored in this repo''s data/. A section prefers its own instructor''s row and falls back to the NULL row.';

-- Swap global quiz_number uniqueness for per-owner uniqueness.
drop index if exists modules_quiz_number_uniq;

create unique index if not exists modules_owner_quiz_uniq
  on modules (instructor_id, quiz_number) nulls not distinct;

commit;
