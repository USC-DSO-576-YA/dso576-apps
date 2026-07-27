-- =============================================================================
-- 202615_app_settings.sql — tiny global settings store (name-keyed jsonb).
--
-- Why: Peng wants runtime toggles for app-level behavior without a deploy —
-- first use: the signed-out landing page (`landing_mode`: "auto" = date
-- window in lib/core/term.ts [/setup week 1, /hw after], "setup" / "hw" =
-- forced), toggled from the admin Overview tab. The old per-section
-- enrollment_open runtime flag is gone (FERPA cutover); this is its
-- deliberately minimal, identity-free successor for GLOBAL knobs only.
--
-- De-identification posture: no FK to accounts, no identity columns, and
-- values are instructor-set config — clock time on `updated_at` is fine
-- (instructor/system row, plan §2.5). check_rls.py + check_deident.py after.
--
-- applied: 2026-07-27 (live Supabase, same day as 202614)
-- =============================================================================

begin;

create table app_settings (
  key        text primary key,               -- e.g. 'landing_mode'
  value      jsonb not null,                 -- setting payload (shape per key)
  updated_at timestamptz not null default now()
);

alter table app_settings enable row level security;

commit;
