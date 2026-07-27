-- =============================================================================
-- 202614_deidentify.sql — FERPA de-identification: the app becomes fully
-- pseudonymous. Plan: development/shared/FERPA_DEIDENT_PLAN.md (§3 is this
-- file's spec; §2 the design decisions). Signed off by Peng 2026-07-26.
--
-- Why: identifiable student records (names, USC emails, GitHub usernames,
-- timestamps) currently live on services with no USC contract. After this
-- migration an account is a random public HANDLE (`S-` + 6 chars) plus a
-- secret 12-char login CODE, minted offline from the official roster
-- (scripts/mint_accounts.py); the handle↔person mapping exists only on USC
-- OneDrive/laptop. The DB keeps no name, no email, no GitHub username, and
-- no time-of-day on any account-linked row (dates only, Pacific — plan §2.5).
--
-- No real student data exists (all rows are debug/test data — wipe
-- pre-authorized by Peng 2026-07-26); clean rebuild, NOT a data migration.
--
-- What it does, in order (ONE transaction):
--   1.  Drop export_responses (it selects students.name/email + committed_at;
--       Postgres would refuse the drops below otherwise). Rebuilt in step 14.
--   2.  WIPE: truncate all student-produced rows; delete all non-preview
--       students (cascades access_codes / student_profiles / cw_repos rows).
--   3.  Drop student_profiles (profile info moves to a Brightspace survey)
--       and cw_repos (per-student GitHub provisioning is deleted — students
--       clone shared per-week course repos now).
--   4.  students -> accounts: rename table + constraints + index; DROP the
--       identity columns (name, email, github_username + its partial index,
--       on_roster) and created_at; ADD handle (unique, backfilled on the two
--       preview rows with the reserved alphabet-valid handles S-PREVWP/
--       S-PREVWY before going NOT NULL), instructor_note, created_on date
--       (Pacific default; existing = preview rows get the migration date),
--       first_login_on date (set by the app on first successful login).
--   5.  access_codes: student_id -> account_id (+ constraint renames); drop
--       created_at.
--   6.  attempts: student_id -> account_id (+ constraint renames); drop
--       started_at.
--   7.  attempt_items: drop updated_at / ai_evaluated_at; committed_at ->
--       committed_on date (empty table: drop + add).
--   8.  eval_cache: drop created_at.
--   9.  icw_submissions: REBUILD (empty; drop + recreate) — bigserial PK
--       (draft ordering by id), account_id, `submitted boolean` replaces the
--       submitted_at/updated_at/created_at timestamps (submitted-vs-draft
--       derives from the boolean + session close, whose timestamps live on
--       icw_sessions — instructor rows, allowed clock time). RLS re-enabled
--       in the same transaction (CLAUDE.md invariant).
--  10.  student_checkins -> account_checkins: REBUILD (empty; drop +
--       recreate) — bigserial PK, created_on date; history ordering is by id.
--       The old (created_at desc) "recent" index is NOT recreated: the feed
--       orders by id desc, which the PK index serves. RLS re-enabled.
--  11.  sections: drop enrollment_open (there is no signup to gate — plan
--       §4.8 inventories every code consumer, removed with the web change).
--  12.  icw_sessions: add is_warmup (the "warm-up (doesn't count)" toggle —
--       excluded from BOTH sides of participation math; session 1 runs as a
--       warm-up so codeless students aren't penalized).
--  13.  hw_weeks: template_repo -> clone_repo (the shared per-week course
--       repo students clone); drop repo_prefix (repo names no longer built
--       per student).
--  14.  Re-mint the two preview access codes at 12 chars (30-symbol
--       unambiguous alphabet — same as the web/minter generators).
--  15.  Rebuild export_responses: handle instead of name/email,
--       committed_on instead of committed_at; same security posture
--       (security_invoker = on; preview accounts excluded at the source).
--       Its column list is asserted by scripts/check_deident.py.
--
-- After applying: run scripts/check_rls.py AND scripts/check_deident.py;
-- db/schema.sql + docs/DATA_MODEL.md rewritten in the same change.
-- Down-migration: 202614_deidentify_down.sql (dev-safety only — identity
-- columns come back NULLABLE; wiped rows are gone either way).
--
-- applied: 2026-07-27 (live Supabase; wipe pre-authorized — only the two
--          preview rows existed. check_rls.py + check_deident.py passed
--          against live immediately after.)
-- =============================================================================

begin;

-- 1. The view selects students.name/email and attempt_items.committed_at —
--    it must go before the column drops. Rebuilt in step 15.
drop view if exists export_responses;

-- 2. WIPE (pre-authorized): every student-produced row. One truncate so FK
--    ordering is moot; then the non-preview roster rows (cascades their
--    access_codes / student_profiles / cw_repos children).
truncate table eval_cache, attempt_items, attempts, icw_submissions,
               student_checkins;
delete from students where preview_owner is null;

-- 3. Dead subsystems. Profile info moves to a Brightspace survey; per-student
--    repo provisioning is deleted outright (clone-only per-week course repos).
drop table student_profiles;
drop table cw_repos;

-- 4. students -> accounts. -------------------------------------------------
alter table students rename to accounts;
alter table accounts rename constraint students_pkey to accounts_pkey;
alter table accounts rename constraint students_section_id_fkey
  to accounts_section_id_fkey;
alter table accounts rename constraint students_pinned_module_id_fkey
  to accounts_pinned_module_id_fkey;
alter table accounts rename constraint students_preview_owner_key
  to accounts_preview_owner_key;
alter table accounts rename constraint students_preview_owner_fkey
  to accounts_preview_owner_fkey;
alter index students_section_idx rename to accounts_section_idx;

-- Identity + timestamp columns go. (students_email_key and the partial
-- students_github_idx drop with their columns.)
alter table accounts drop column name;
alter table accounts drop column email;
alter table accounts drop column github_username;
alter table accounts drop column created_at;
alter table accounts drop column on_roster;

-- The public pseudonym. Backfill the two preview rows with the RESERVED
-- handles (alphabet-valid: no 0/O/1/I/L/U) before NOT NULL — an unexpected
-- extra row would fail the NOT NULL here, which is the correct hard stop.
alter table accounts add column handle text;
update accounts set handle = case preview_owner
  when 'ps' then 'S-PREVWP'
  when 'ya' then 'S-PREVWY'
end;
alter table accounts alter column handle set not null;
alter table accounts add constraint accounts_handle_key unique (handle);

alter table accounts add column instructor_note text;  -- dossier-editable, shown on /me; handles only, no names (purge NULLs it)
alter table accounts add column created_on date not null
  default ((now() at time zone 'America/Los_Angeles')::date);
  -- Pacific DATE (no time-of-day). Existing rows = the two preview accounts
  -- get the migration date. Feeds late-enrollee participation fairness.
alter table accounts add column first_login_on date;
  -- set once by the app on first successful login; NULL = "Never signed in"
  -- (the delivery-failure detector; also targets code-card printing)

-- 5. access_codes. ---------------------------------------------------------
alter table access_codes rename column student_id to account_id;
alter table access_codes rename constraint access_codes_student_id_fkey
  to access_codes_account_id_fkey;
alter table access_codes rename constraint access_codes_student_id_key
  to access_codes_account_id_key;
alter table access_codes drop column created_at;

-- 6. attempts. -------------------------------------------------------------
alter table attempts rename column student_id to account_id;
alter table attempts rename constraint attempts_student_id_fkey
  to attempts_account_id_fkey;
alter table attempts rename constraint attempts_student_id_module_id_key
  to attempts_account_id_module_id_key;
alter table attempts drop column started_at;

-- 7. attempt_items: date-only commit marker; no autosave/AI clock times.
--    (Table is empty — drop + add is a clean type change.)
alter table attempt_items drop column updated_at;
alter table attempt_items drop column ai_evaluated_at;
alter table attempt_items drop column committed_at;
alter table attempt_items add column committed_on date;  -- Pacific date, set at commit
-- (The ai_evaluation failure marker loses its `at` field too — app-level;
--  retry uses attempt counts, not stored clock time.)

-- 8. eval_cache: derived-from-answers content; no clock. --------------------
alter table eval_cache drop column created_at;

-- 9. icw_submissions rebuild: bigserial PK, account_id, submitted boolean.
--    Draft-vs-submitted: `submitted` OR the session closed (close times live
--    on icw_sessions, an instructor-action row).
drop table icw_submissions;
create table icw_submissions (
  id         bigserial primary key,
  session_id uuid not null references icw_sessions(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  responses  jsonb not null default '{}'::jsonb,   -- { fieldId: text-or-choiceId }
  submitted  boolean not null default false,       -- set on final submit; close auto-finalizes via icw_sessions
  unique (session_id, account_id)                  -- upsert key; covers `where session_id=?`
);
alter table icw_submissions enable row level security;

-- 10. student_checkins -> account_checkins rebuild: bigserial PK (history
--     orders by id desc — the PK index serves the recent feed), date-only.
drop table student_checkins;
create table account_checkins (
  id         bigserial primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  status     text not null check (status in ('going_well','getting_by','struggling')),
  message    text,                                 -- optional; per-row redact = content-clear, never row-delete
  created_on date not null
    default ((now() at time zone 'America/Los_Angeles')::date)
);
create index account_checkins_account_idx
  on account_checkins (account_id, id desc);
alter table account_checkins enable row level security;

-- 11. sections: no signup to gate. -----------------------------------------
alter table sections drop column enrollment_open;

-- 12. icw_sessions: the warm-up toggle (instructor-action row — clock
--     timestamps on this table are kept by design).
alter table icw_sessions add column is_warmup boolean not null default false;

-- 13. hw_weeks: shared per-week course repo. -------------------------------
alter table hw_weeks rename column template_repo to clone_repo;
alter table hw_weeks drop column repo_prefix;

-- 14. Re-mint the two preview codes at 12 chars, 30-symbol unambiguous
--     alphabet (matches web generateCode / mint_accounts.py). The lateral
--     subquery references a.id so each account row mints its OWN code
--     (never one shared evaluation). gen_random_bytes = pgcrypto (already
--     required by schema.sql); the tiny modulo bias (256 % 30) is
--     irrelevant for two instructor preview credentials.
update access_codes ac
set code = mint.code
from accounts a
cross join lateral (
  select string_agg(
           substr('23456789ABCDEFGHJKMNPQRSTVWXYZ',
                  get_byte(gen_random_bytes(1), 0) % 30 + 1, 1),
           '' order by i) as code
  from generate_series(1, 12) as s(i)
  where a.id is not null   -- correlation: force a fresh mint per row
) mint
where a.preview_owner is not null
  and ac.account_id = a.id;

-- 15. Rebuild export_responses: handle-keyed, date-only. Same posture:
--     security_invoker so RLS deny-all on the base tables protects it,
--     preview accounts excluded at the source, key material last under the
--     instructor-only comment. Column list is asserted by check_deident.py.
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
  (ai.order_index < m.required_count) as is_homework,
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
