-- =============================================================================
-- 202613_parts_model.sql — Quiz engine: parts-based question model (GREENFIELD)
-- Design: development/log/2026-07-23-quiz-parts-model-plan.md (§5 storage).
--
-- Why: the real bank (course_contents, modules 01–08 authored) is dominated by
-- MULTI-PART questions (MC stem + fill-in table, verdict + justification, code
-- + self-trace) that the flat two-type model (mcq / short_answer) cannot
-- represent. The unit of interaction moves from "question" to "part": a
-- question is a markdown prompt + ordered jsonb `parts` (student-safe config),
-- with all key material in a separate reveal-only `answer_key` jsonb and the
-- AI-grading `rubric` staying its own never-client column. Selection
-- re-organizes around the bank's Route/Group structure (`route` replaces the
-- topic_group/difficulty strata); `title` is a new student-facing heading.
--
-- Nothing is live (no real students; bank still in flux — confirmed with the
-- instructor), so like 202608_practice_v2.sql this is a clean-slate cutover:
-- quiz content + attempt data are TRUNCATED, not backfilled. The one thing
-- worth saving is questions.choice_explanations — it exists ONLY in the DB
-- (written by the now-retired enrich_mcq_explanations.py, never in data/
-- files) — so it is snapshotted to a plain table first; the one-off converter
-- (scripts/convert_legacy_bank.py, plan §10.2) folds it into the converted
-- authoring files. The legacy `explanation` column rides along for the
-- converter's fill rule (it becomes the correct option's explanation entry).
--
-- What it does, in order (ONE transaction):
--   1. Snapshot MCQ choice_explanations (+ explanation) to
--      legacy_choice_explanations_snapshot; RLS enabled in the same
--      transaction (CLAUDE.md invariant).
--   2. Drop export_responses — it selects the dropped columns below, so
--      Postgres would refuse the column drops otherwise (precedent:
--      202608_practice_v2.sql / 202611_verdict_cleanup.sql).
--   3. TRUNCATE eval_cache, attempt_items, attempts, questions (clean slate).
--   4. questions: drop type (its check constraint goes with the column),
--      choices, correct_choice, explanation, choice_explanations,
--      ideal_answer, topic, topic_group, difficulty, inputs; add route,
--      title, parts, answer_key (rubric KEPT as-is — separate column
--      precisely so the reveal path cannot name it); re-point
--      questions_stratum_idx at (module_id, route).
--   5. attempt_items: drop answer_text / selected_choice; add `answers`
--      jsonb (per-part draft map) + `part_correct` jsonb (auto-part grades,
--      written at commit).
--   6. modules: rename blueprint -> draws (reset to '[]' — the old slot
--      format is incompatible; seed_questions.py repopulates draws AND the
--      kept, seeder-computed required_count = Σ count on the next seed);
--      add route_labels.
--   7. Rebuild export_responses over the new columns — same security
--      posture: security_invoker = on, preview students excluded at the
--      source, key material last under the instructor-only comment.
--
-- After applying: run scripts/check_rls.py; then seed via the converter +
-- scripts/seed_questions.py. db/schema.sql + docs/DATA_MODEL.md updated in
-- the same change.
--
-- applied: 2026-07-23 (dev DB, pre-launch — confirmed no real data)
-- =============================================================================

begin;

-- 1. Snapshot DB-only MCQ explanation material before the truncate destroys
--    it. Plain table, keyed the same way the converter thinks: (module_slug,
--    source). All MCQ rows are taken (coverage is partial — enrich stored
--    partial mappings and some rows are NULL; the converter's fill rule
--    handles the gaps). Transitional: dropped at cutover with the converter.
create table legacy_choice_explanations_snapshot (
  module_slug         text not null,             -- modules.slug at snapshot time (quiz-01 ..)
  source              text not null,             -- legacy bank id, e.g. MCQ-07
  choice_explanations jsonb,                     -- {choiceId: rationale} | null (partial coverage)
  explanation         text                       -- legacy correct-answer explanation (fill rule input)
);

insert into legacy_choice_explanations_snapshot
  (module_slug, source, choice_explanations, explanation)
select m.slug, q.source, q.choice_explanations, q.explanation
from questions q
join modules m on m.id = q.module_id
where q.type = 'mcq';

alter table legacy_choice_explanations_snapshot enable row level security;

-- 2. The view selects eleven of the columns dropped below (nine on
--    questions, two on attempt_items) — it must go first.
drop view if exists export_responses;

-- 3. Clean slate (nothing live). One statement so FK ordering is moot.
truncate table eval_cache, attempt_items, attempts, questions;

-- 4. questions -> parts model. --------------------------------------------
alter table questions drop column if exists type;      -- check constraint drops with it
alter table questions drop column if exists choices;
alter table questions drop column if exists correct_choice;
alter table questions drop column if exists explanation;
alter table questions drop column if exists choice_explanations;
alter table questions drop column if exists ideal_answer;
alter table questions drop column if exists topic;
alter table questions drop column if exists topic_group;
alter table questions drop column if exists difficulty;
alter table questions drop column if exists inputs;

-- Table is empty, so NOT NULL without defaults is safe.
alter table questions add column route      text  not null;   -- bank Route/Group letter; selection stratum
alter table questions add column title      text  not null;   -- student-facing, spoiler-free heading
alter table questions add column parts      jsonb not null;   -- PartConfig[] — student-safe config ONLY
alter table questions add column answer_key jsonb not null;   -- AnswerKey    *** reveal-only ***
-- rubric (text, null unless open parts) KEPT unchanged  *** NEVER sent to client ***

-- Selection stratum is now (module_id, route).
drop index if exists questions_stratum_idx;
create index questions_stratum_idx on questions (module_id, route);

-- 5. attempt_items -> per-part answers. ------------------------------------
alter table attempt_items drop column if exists answer_text;
alter table attempt_items drop column if exists selected_choice;

alter table attempt_items add column answers      jsonb not null default '{}'::jsonb;
                                                  -- {partId: PartAnswer} — draft autosave merges per part
alter table attempt_items add column part_correct jsonb;
                                                  -- {partId: {correct, cells?}} — auto parts, set at commit

-- 6. modules: blueprint -> draws + route_labels. ---------------------------
alter table modules rename column blueprint to draws;
-- Old blueprint slot arrays are format-incompatible with [{route, count}];
-- reset. seed_questions.py repopulates draws AND required_count (kept,
-- seeder-computed = Σ count) on the next seed — until then the module has an
-- empty pool anyway (questions were truncated).
update modules set draws = '[]'::jsonb;

alter table modules add column route_labels jsonb not null default '{}'::jsonb;
                                                  -- {route: human label}, e.g. {"A": "Trace plain Python"}

-- 7. Rebuild export_responses over the new columns. Same posture as before:
--    security_invoker so RLS deny-all on the base tables protects it, preview
--    students excluded at the source, is_homework unchanged.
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
  q.route,
  q.title,
  q.prompt,
  q.parts,
  ai.answers,
  ai.part_correct,
  ai.is_committed,
  ai.committed_at,
  ai.is_correct,
  ai.ai_evaluation,
  ai.ai_model,
  -- instructor-only (offline pipeline only; never selected by student routes):
  q.answer_key,
  q.rubric
from attempt_items ai
  join attempts  a  on a.id = ai.attempt_id
  join questions q  on q.id = ai.question_id
  join modules   m  on m.id = a.module_id
  join students  st on st.id = a.student_id
where st.preview_owner is null;

commit;
