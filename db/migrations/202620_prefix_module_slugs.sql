-- =============================================================================
-- 202620_prefix_module_slugs.sql — EVERY module is owned and prefixed.
--
-- Why: 202618 introduced instructor_id with NULL meaning "shared/default", which
-- left the course's own 13 banks unprefixed (`quiz-01`) while a co-instructor's
-- variants were prefixed (`ya-quiz-01`). In the admin console that reads as an
-- unlabelled row next to a labelled one — precisely the ambiguity the feature
-- exists to remove ("whose Quiz 1 am I looking at?"). Decision: there is ALWAYS
-- a prefix. Peng's banks are `ps-quiz-NN`, owned by 'ps'.
--
--   update: instructor_id NULL -> 'ps', slug 'quiz-NN' -> 'ps-quiz-NN'  (13 rows)
--   then:   instructor_id NOT NULL  — an unowned module can no longer exist.
--
-- The "shared tier" CONCEPT is replaced by a DESIGNATED DEFAULT OWNER: a section
-- prefers its own instructor's variant and falls back to
-- DEFAULT_CONTENT_OWNER ('ps' — web/src/lib/core/instructors.ts), so a
-- co-instructor who has not authored week N still serves Peng's week N rather
-- than a blank quiz. "She can use mine if desired, but default to hers."
--
-- Safe on live data:
--   * `slug` is a LABEL, never a foreign key — sections point at modules.id, and
--     attempts/attempt_items/questions all reference modules.id. Renaming
--     touches no relationship and orphans no history.
--   * modules_slug_key (unique) still holds: 'ps-quiz-NN' collides with nothing
--     ('ya-quiz-NN' differs, and no bare 'quiz-NN' survives).
--   * modules_owner_quiz_uniq (instructor_id, quiz_number) NULLS NOT DISTINCT is
--     kept as-is: with NOT NULL the NULLS clause is now moot but harmless, and
--     ('ps', N) vs ('ya', N) remain distinct.
--
-- OPERATOR IMPACT (Peng's own workflow) — the slug is the seeder/exporter handle:
--   data/quiz-NN.json                 -> data/ps-quiz-NN.json  (+ "instructor_id": "ps")
--   uv run seed_questions.py --module quiz-01
--                                     -> --module ps-quiz-01
--   scripts/out/quiz-01/…             -> scripts/out/ps-quiz-01/…
-- Renamed in the same change; docs/OPERATIONS.md updated.
--
-- check_rls.py + check_deident.py + check_authoring_role.py after.
--
-- applied: 2026-08-17 (prod, via psql; verified 13 rows repointed, 0 unowned
--   modules remain, and every section's current_module_id still resolves)
-- =============================================================================

begin;

-- 1. The course's own banks become explicitly Peng's, and gain the prefix.
update modules
   set instructor_id = 'ps',
       slug          = 'ps-' || slug
 where instructor_id is null;

-- 2. Belt: no module may be unowned from here on. If this fails, an unowned row
--    was created between the update and now — inspect before forcing.
alter table modules alter column instructor_id set not null;

comment on column modules.instructor_id is
  'Owning instructor; NOT NULL — every module is owned and its slug carries the matching <id>- prefix (202620). A section prefers its own instructor''s variant and falls back to DEFAULT_CONTENT_OWNER (core/instructors.ts).';

commit;
