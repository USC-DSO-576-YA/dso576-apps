-- =============================================================================
-- 202611_verdict_cleanup.sql
-- Drop the dead `verdict` columns and tighten export_responses.
--
-- Why: the app never wrote attempt_items.verdict / eval_cache.verdict (the
-- LLM eval stores {feedback_markdown} — or {error, message, at, attempts} on
-- failure — in ai_evaluation jsonb). The Python exporters stopped selecting
-- verdict in the 2026-07-07 scripts-hygiene batch, so the columns are now
-- fully dead. export_responses is rebuilt without ai.verdict and with the
-- preview-student filter baked in (previously convention-only, applied
-- downstream in scripts/pull_responses.py — which keeps its own filter as a
-- belt-and-suspenders).
--
-- APPLIED to live prod 2026-07-08 (whole file, single transaction).
-- =============================================================================

begin;

-- The view selects ai.verdict, so it must go first.
drop view if exists export_responses;

alter table attempt_items drop column if exists verdict;
alter table eval_cache    drop column if exists verdict;

-- Rebuilt: no ai.verdict; preview students excluded at the source.
create or replace view export_responses
  with (security_invoker = on)
as
select
  ai.id              as attempt_item_id,
  a.student_id,
  st.name            as student_name,
  st.email           as student_email,
  st.section_id,
  a.module_id,
  m.slug             as module_slug,
  m.quiz_number,
  ai.question_id,
  ai.order_index,
  (ai.order_index < m.required_count) as is_homework,
  q.type,
  q.prompt,
  q.topic_group,
  q.difficulty,
  q.choices,
  q.inputs,
  ai.answer_text,
  ai.selected_choice,
  ai.is_committed,
  ai.committed_at,
  ai.is_correct,
  ai.ai_evaluation,
  ai.ai_model,
  -- instructor-only (offline pipeline only; never selected by student routes):
  q.correct_choice,
  q.explanation,
  q.choice_explanations,
  q.ideal_answer,
  q.rubric
from attempt_items ai
  join attempts  a  on a.id = ai.attempt_id
  join questions q  on q.id = ai.question_id
  join modules   m  on m.id = a.module_id
  join students  st on st.id = a.student_id
where st.preview_owner is null;

commit;
