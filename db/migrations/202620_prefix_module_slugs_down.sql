-- =============================================================================
-- 202620_prefix_module_slugs_down.sql — reverse 202620_prefix_module_slugs.sql
--
-- Returns Peng's banks to the unprefixed, unowned "shared tier" of 202618:
-- drops the NOT NULL, strips the 'ps-' prefix, and sets instructor_id back to
-- NULL for those rows. Other instructors' variants are left alone.
--
-- Only the 'ps' rows are reverted; if you have since added a SECOND owner whose
-- content is meant to be the default, fix that by hand — this script encodes the
-- original asymmetry (ps == the course default) and nothing else.
--
-- After running this, the app must also be rolled back to a build whose
-- DEFAULT_CONTENT_OWNER fallback tolerates a NULL tier, or sections whose
-- instructor has no variant will resolve to nothing.
-- =============================================================================

begin;

alter table modules alter column instructor_id drop not null;

update modules
   set instructor_id = null,
       slug          = substring(slug from length('ps-') + 1)
 where instructor_id = 'ps'
   and slug like 'ps-%';

commit;
