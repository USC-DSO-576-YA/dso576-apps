-- =============================================================================
-- 202616_sample_settings.sql — per-quiz sample-quiz settings on `modules`.
--
-- Why: practice quizzes become a ladder of "sample quizzes" — small,
-- real-quiz-shaped chunks over the ONE persisted pool
-- (development/shared/SAMPLE_QUIZZES_PLAN.md). `required_count` (seeder-owned,
-- = Σ draws count) is reinterpreted as the PER-SAMPLE size S; the homework/
-- participation target becomes R = min(S × expected_samples, pool). Two new
-- APP-OWNED columns (deliberately NOT in the seeder upsert list, so re-seeding
-- never clobbers them; adjusted at runtime from the admin Quizzes tab):
--
--   * expected_samples      — how many samples count for participation. Added
--                             with DEFAULT 1 so all 13 existing rows are
--                             grandfathered (R = required_count × 1 = today's
--                             targets), then the default flips to 6 for future
--                             rows. NOT NULL, check (> 0).
--   * sample_size_override  — runtime override of S; NULL = use the seed's
--                             required_count. check (> 0).
--
-- export_responses is recreated with the SAME ordered column list and
-- security_invoker = on; ONLY the is_homework expression changes to
--   ai.order_index < coalesce(m.sample_size_override, m.required_count)
--                    * m.expected_samples
-- (behavior-identical during the deploy window: it reduces to
-- required_count × 1 while every row still has expected_samples = 1).
--
-- Pure DDL, idempotent, NO data-ops (the quiz-1 override/expected_samples
-- bump happens post-deploy via the admin card, so a fresh dev DB migrates
-- identically).
--
-- De-identification posture: two plain int config columns on `modules` (an
-- instructor/system table outside the enforced closure); no identity, no
-- clock time. check_rls.py + check_deident.py after (the latter asserts the
-- view's exact column list, which is unchanged).
--
-- applied: 2026-07-29 (prod, via psql; check_rls + check_deident passed)
-- =============================================================================

begin;

alter table modules add column if not exists expected_samples int not null default 1
  check (expected_samples > 0);

alter table modules alter column expected_samples set default 6;

alter table modules add column if not exists sample_size_override int
  check (sample_size_override > 0);

-- Same ordered column list as the 202614-era view (asserted by
-- scripts/check_deident.py); only is_homework changes.
create or replace view export_responses
  with (security_invoker = on)
as
select
  ai.id              as attempt_item_id,
  a.account_id,
  acc.handle,
  acc.section_id,
  a.module_id,
  m.slug             as module_slug,
  m.quiz_number,
  ai.question_id,
  ai.order_index,
  (ai.order_index < coalesce(m.sample_size_override, m.required_count) * m.expected_samples) as is_homework,
  q.route,
  q.title,
  q.prompt,
  q.parts,
  ai.answers,
  ai.part_correct,
  ai.is_committed,
  ai.committed_on,
  ai.is_correct,
  ai.ai_evaluation,
  ai.ai_model,
  -- instructor-only (offline pipeline only; never selected by student routes):
  q.answer_key,
  q.rubric
from attempt_items ai
  join attempts a   on a.id  = ai.attempt_id
  join questions q  on q.id  = ai.question_id
  join modules m    on m.id  = a.module_id
  join accounts acc on acc.id = a.account_id
where acc.preview_owner is null;

commit;
