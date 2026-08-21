# `scripts/` — offline Python toolchain

Instructor-side command-line tools, managed by [`uv`](https://docs.astral.sh/uv/).
They run from a laptop (never deployed) and connect **directly** to Supabase
Postgres via `DATABASE_URL` (which bypasses RLS). Every script has a module
docstring and `--help`; every DB connection goes through `db.get_engine()`.

Audited 2026-07-06 (consolidation phase 1) — see
`development/log/2026-07-06-scripts-audit.md` for verdicts and deletions.

## Setup (once)

```bash
cd scripts
uv sync          # create the venv + install deps (uv.lock is checked in)
```

Checks (both run in CI): `uv run pytest` + `uv run ruff check .`
(lint config in `pyproject.toml`).

`DATABASE_URL` is read from `scripts/.env` or the repo-root `.env` (use the
Supabase **Session pooler** string; the direct connection is IPv6-only).
`db.py` normalizes the scheme to `postgresql+psycopg://`.

> `DATABASE_URL` points at the **live prod DB**. The `seed_*` / `import_*` /
> `provision_codes.py` / `purge_term.py` scripts write to it — run them
> deliberately (provision and purge are dry-run by default). `export_*`,
> `pull_responses.py`, `check_rls.py`, and `check_deident.py` are read-only on
> the DB.

After the FERPA de-identification migration the app is **pseudonymous**: a row
is an ACCOUNT keyed by a public HANDLE (`S-` + 6), never a name/email. **No
script here reads or writes an identity** — accounts are minted as anonymous
handle+code pairs and the instructor keeps the handle↔student record outside
this repo (2026-08-17: `mint_accounts.py` and `github_invites.py` were deleted
for handling rosters, emails and GitHub usernames; don't reintroduce that). See
`development/shared/FERPA_DEIDENT_PLAN.md`.

## Scripts

| Script | One line |
|---|---|
| `db.py` | Shared plumbing (imported, not run): loads `.env`, builds the SQLAlchemy engine from `DATABASE_URL`. |
| `seed_core.py` | Upsert instructors / sections / quiz_schedule from `data/*` (no deletes; `--dry-run` validates only). |
| `import_core.py` | Round-trip import of the same four files (incl. `calendar.csv`) from `data/` or an edited export dir (`--from`, optional `--prune`). |
| `export_core.py` | Dump the core config to four editable files (`instructors.json`, `sections.json`, `quiz_schedule.csv`, `calendar.csv`) in `scripts/out/` (read-only; feed back via `import_core.py`). |
| `seed_questions.py` | Seed a module's parts-model quiz content from `data/<slug>.json` (`--module`, or `--all` = every data file with a `"questions"` key; `--dry-run` = JSON Schema + the 14 QUIZ_BANK_SPEC.md semantic checks, no DB). Key-splits inline keys into student-safe `parts` + reveal-only `answer_key`, computes `required_count` from `draws`, auto-invalidates `eval_cache` on revision, and re-grades committed items' auto parts when `answer_key` changed. |
| `grading.py` | Library: the Python mirror of the app's grading semantics in `web/src/lib/quiz/parts.ts` (normalization, Accept matching, per-kind `grade`) — powers the seeder's `answer_key` re-grade; the two implementations MUST agree exactly. |
| `identifiers.py` | Library: THE shared HANDLE/CODE spec (alphabet, lengths, `generate_handle`/`generate_code`, `classify_identifier_input`, `format_code`) — loaded from the cross-language fixture `web/src/lib/core/fixtures/identifier-fixtures.json`, shared with `identity.test.ts`. |
| `provision_codes.py` | **THE account minter**: provision N ANONYMOUS accounts per section (handle + code, attached to nobody — this repo never learns who gets which). Dry-run by default; `--apply` mints + writes ONE CSV (`--out`, default `scripts/codes-<today>.csv`, gitignored) grouped by section and SHUFFLED within each section. Add-only (re-run tops a section up); refuses to overwrite an existing code file; the CSV is written inside the DB transaction so a failed write rolls the accounts back. Delivery (who gets which pair) happens outside the repo — see `docs/OPERATIONS.md` §4. |
| `export_grades.py` | Per-quiz CSVs from `export_responses`: `out/<slug>/responses.csv` (row per account × committed question) + `summary.csv` (row per account, scored `auto_parts_correct`/`auto_parts_total` + open-parts-answered — the `mcq_pct` replacement); handle-keyed, reads STORED `part_correct`, never re-grades (`--module` or `--all`; `--dry-run` prints the plan, no DB). `--out DIR` moves the output root. |
| `pull_responses.py` | Per-account Markdown grading copies (`out/<slug>/<handle>.md`; every part rendered per its kind, stored ✓/✗ grades, instructor-only keys/rubrics + AI feedback); `--participation` writes `out/participation.csv` (handle-keyed, date-only, warm-up sessions excluded from both held + submission counts); `--inclass-sessions` writes `out/inclass/sessions.csv` + `responses.csv` — session-level in-class EVIDENCE (session-time `section_id`, Pacific date, `is_warmup`, `closed`, the question snapshot; per existing submission: handle, stored `submitted`, derived `effective_submitted` via the same rule as `--participation`, stored responses JSON). No account×session cross-product; warm-ups retained + flagged; refuses to overwrite without `--force`. `--out DIR` moves the output root for EVERY mode. `--dry-run` prints the plan, no DB. |
| `export_accounts.py` | The weekly account glean / at-risk twin: one row per account with handle, section, chips (Never signed in / Low participation / Struggling), latest check-in, participation ×2, note-set flag → `out/accounts.csv` (read-only; `--out DIR` moves the output root; `--dry-run` prints the plan, no DB). |
| `check_rls.py` | Guardrail: fail if any public base table has RLS disabled (read-only; `--dry-run` skips the DB). |
| `check_deident.py` | De-identification guardrail (FERPA plan §7): no identity columns on any table, no time-of-day on the enforced set, no account-linking column (`account_id`/`handle`) on a base table outside the FK closure, and the `export_responses` column allowlist — read-only; `--dry-run` skips the DB. |
| `deident_tables.py` | Library (imported by `check_deident.py` + `purge_term.py`): THE enforced table set = inbound FK closure of `accounts` ∪ `{eval_cache}`. |
| `purge_term.py` | End-of-term purge (FERPA plan §5.5): truncate the enforced set (minus `accounts`), delete non-preview accounts (codes cascade), keep the two preview rows with fresh codes + NULLed notes. Dry-run by default; `--apply` requires a typed confirm phrase. |
| `answered.py` | Library: the single offline "answered" definition (the soft-complete commit gate) — **kept in sync with the per-kind `isAnswered` in `web/src/lib/quiz/parts.ts` via the SHARED fixtures** `web/src/lib/quiz/fixtures/answered-fixtures.json` (one source of truth, two runners). |
| `test_answered.py` | Runs every case in the shared `answered-fixtures.json` through `answered.py` (`parts.test.ts` runs the SAME cases through the app) — `uv run pytest test_answered.py`. |
| `test_*.py` | Pure-function tests (no DB): core-config validation + schedule loader; the parts seeder + grading mirror; the identifier spec (`test_identifiers.py` — every classify vector + shape regexes); the account minter (`test_provision_codes.py` — section selection, add-only plan, shuffle, never-overwrite guard, CSV round trip, unique handles/codes vs reserved + existing); the de-identification self-tests (`test_check_deident.py` — FK-closure direction, identity/time offenders, view allowlist); the purge plan (`test_purge_term.py`); the export pipelines + participation warm-up exclusion. `uv run pytest` runs everything. |

**`--out DIR` = the output ROOT** (the stand-in for the gitignored
`scripts/out/`) and means the same thing in `export_accounts.py`,
`export_grades.py`, `export_core.py`, and every `pull_responses.py` mode, with
the same layout underneath (`<root>/<slug>/`, `participation.csv`,
`accounts.csv`, `inclass/`). Point a weekly pull straight at a protected
folder instead of exporting into the repo and copying by hand; `--dry-run`
prints the resolved destination without a DB connection. (`provision_codes.py
--out` is the exception — there it names the code FILE, not a directory.) See
[docs/ANALYTICS.md](../docs/ANALYTICS.md) §2.


Support files: `scripts/out/` is the gitignored output directory; `codes*.csv`
/ `students*.csv` are gitignored because they carry access codes. A code pack
written by `provision_codes.py` is live credentials — keep it on the USC laptop
/ OneDrive, never commit it.

## Notes

- **The quiz pipeline is parts-model, one file per module:**
  `seed_questions.py` ingests `data/quiz-NN.json` (the authoring format of
  `docs/QUIZ_BANK_SPEC.md` + `data/quiz.schema.json` — parts with INLINE
  keys), key-splits into `parts`/`answer_key`, and upserts on
  `(module_id, source)`. Real banks are authored per `docs/QUIZ_BANK_SPEC.md`
  (generation handoff: `docs/QUIZ_BANK_GENERATION.md`, run in the
  course_contents repo) and replace a module's remaining machine-converted
  `MCQ`/`R1`/`R2` content wholesale via `--replace-bank` — there is no
  converter step (the 2025-era one-off `convert_legacy_bank.py` and its
  inputs were deleted 2026-07-30; see `docs/OPERATIONS.md` §20).
- **Keep the two app↔script mirrors in lockstep with
  `web/src/lib/quiz/parts.ts`**: `answered.py` (the soft-complete commit
  gate) syncs via the SHARED fixtures
  `web/src/lib/quiz/fixtures/answered-fixtures.json` — add cases there,
  never as parallel lists — and `grading.py` (normalization/Accept/per-kind
  grading) must agree exactly or the seeder's re-grade diverges from the
  app's commit grades. The **HANDLE + CODE spec** has the same lockstep:
  `identifiers.py` ⇄ `web/src/lib/core/identity.ts` share the fixture
  `web/src/lib/core/fixtures/identifier-fixtures.json` (alphabet, lengths,
  every `classify` vector) — change behavior there first, then both sides.
- **Re-seeding is safe** (idempotent upserts). `sections.enrollment_open` was
  removed by the FERPA de-identification migration (no self-signup to gate), so
  `seed_core.py` / `import_core.py` / `export_core.py` no longer read or write
  it.
- **Preview accounts are excluded everywhere.** The two instructor preview
  accounts (`accounts.preview_owner IS NOT NULL` — see
  `development/shared/PREVIEW_MODE_PLAN.md`) never appear in `export_grades.py`,
  `export_accounts.py`, or `pull_responses.py` output (grading copies AND
  `--participation`); `provision_codes.py` never mints/drops them; and
  `purge_term.py` PRESERVES them (fresh codes, NULLed notes) while deleting all
  other accounts.
