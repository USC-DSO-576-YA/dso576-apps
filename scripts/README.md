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

> `DATABASE_URL` points at the **live prod DB**. The `seed_*` and `import_*`
> scripts write to it — run them deliberately. `export_*`,
> `pull_responses.py`, and `check_rls.py` are read-only on the DB;
> `convert_legacy_bank.py` rewrites files under `data/` and never connects.

## Scripts

| Script | One line |
|---|---|
| `db.py` | Shared plumbing (imported, not run): loads `.env`, builds the SQLAlchemy engine from `DATABASE_URL`. |
| `seed_core.py` | Upsert instructors / sections / quiz_schedule from `data/*` (no deletes; `--dry-run` validates only). |
| `import_core.py` | Round-trip import of the same four files (incl. `calendar.csv`) from `data/` or an edited export dir (`--from`, optional `--prune`). |
| `export_core.py` | Dump the core config to four editable files (`instructors.json`, `sections.json`, `quiz_schedule.csv`, `calendar.csv`) in `scripts/out/` (read-only; feed back via `import_core.py`). |
| `seed_questions.py` | Seed a module's parts-model quiz content from `data/<slug>.json` (`--module`, or `--all` = every data file with a `"questions"` key; `--dry-run` = JSON Schema + the 14 QUIZ_BANK_SPEC.md semantic checks, no DB). Key-splits inline keys into student-safe `parts` + reveal-only `answer_key`, computes `required_count` from `draws`, auto-invalidates `eval_cache` on revision, and re-grades committed items' auto parts when `answer_key` changed. |
| `grading.py` | Library: the Python mirror of the app's grading semantics in `web/src/lib/quiz/parts.ts` (normalization, Accept matching, per-kind `grade`) — powers the seeder's `answer_key` re-grade; the two implementations MUST agree exactly. |
| `convert_legacy_bank.py` | **ONE-OFF converter** (retired at cutover, with its inputs): rewrote the legacy blueprint/MCQ/interview-bank content in place as parts-model `data/quiz-NN.json` files on the synthetic routes `MCQ`/`R1`/`R2` (`--snapshot-json` folds the pre-truncate `choice_explanations` snapshot into per-option explanations). |
| `enrich_mcq_explanations.py` | **Legacy** (dead against the parts schema — the `choice_explanations` column is gone; deleted at cutover): per-option rationales are now a REQUIRED authored field (`explanations`) in the bank files, so its job moved to the content agent. |
| `import_roster.py` | Import a USC roster CSV as authoritative enrollment: prints a change plan + asks to confirm (`--yes` to skip), backs the affected rows up to `backups/` first, then upserts students, mints codes, flags absentees (`--dry-run`; undo via `--restore <backup.json>`, add `--delete-inserts` to also delete inserted students that have no committed work). |
| `provision_week.py` | Provision one homework week's per-student GitHub repos for a section (offline twin of the admin "Provision week NN" button; needs `GITHUB_PROVISION_TOKEN`; `--dry-run` needs neither token nor GitHub). |
| `export_students.py` | One-row-per-student CSV: section, instructor, access code, repo status, quiz progress → `out/students.csv`. |
| `export_grades.py` | Per-quiz CSVs from `export_responses`: `out/<slug>/responses.csv` (row per student × committed question) + `summary.csv` (row per student, scored `auto_parts_correct`/`auto_parts_total` + open-parts-answered — the `mcq_pct` replacement); reads STORED `part_correct`, never re-grades (`--module` or `--all`; `--dry-run` prints the plan, no DB). |
| `pull_responses.py` | Per-student Markdown grading copies (every part rendered per its kind, the stored per-cell ✓/✗ auto grades, instructor-only answer keys/model answers/rubrics + AI feedback) → `out/<slug>/` (`--dry-run` prints the plan, no DB). |
| `check_rls.py` | Guardrail: fail if any public base table has RLS disabled (read-only; `--dry-run` skips the DB). |
| `answered.py` | Library: the single offline "answered" definition (the soft-complete commit gate) — **kept in sync with the per-kind `isAnswered` in `web/src/lib/quiz/parts.ts` via the SHARED fixtures** `web/src/lib/quiz/fixtures/answered-fixtures.json` (one source of truth, two runners). |
| `parsers.py` | **Legacy** library (converter input, deleted at cutover): parses the Round-1/Round-2 interview banks for `convert_legacy_bank.py` (`uv run python parsers.py <r1.md> <r2.md>` self-tests). |
| `test_answered.py` | Runs every case in the shared `answered-fixtures.json` through `answered.py` (`parts.test.ts` runs the SAME cases through the app) — `uv run pytest test_answered.py`. |
| `test_seed_core.py` / `test_seed_questions.py` / `test_grading.py` / `test_import_roster.py` / `test_convert_legacy_bank.py` / `test_pull_responses.py` / `test_export_grades.py` / `test_enrich_mcq_explanations.py` / `test_parsers.py` | Pure-function tests (no DB): core-config validation + schedule CSV loader; the parts seeder (schema validation, the 14 semantic checks with pinned error text, key-split, eval-cache/re-grade detection, `--all` discovery); the parts.ts grading mirror; roster CSV parsing + the import change plan + the delete-inserts guard; converter round-trip; the two export pipelines (fixtures, per-part rendering, the auto-parts scoring); the two legacy suites. `uv run pytest` runs everything. |

Support files: `roster.csv` is a **sample** roster (fake `example.edu`
students — swap in a real USC export for `import_roster.py`); `scripts/out/`
is the gitignored output directory; `codes*.csv` / `students*.csv` are
gitignored because they carry access codes.

## Notes

- **The quiz pipeline is parts-model, one file per module:**
  `seed_questions.py` ingests `data/quiz-NN.json` (the authoring format of
  `docs/QUIZ_BANK_SPEC.md` + `data/quiz.schema.json` — parts with INLINE
  keys), key-splits into `parts`/`answer_key`, and upserts on
  `(module_id, source)`. The legacy inputs (`data/mcqs-quiz-NN.json`,
  `data/banks/`, `parsers.py`, `enrich_mcq_explanations.py`) survive only as
  `convert_legacy_bank.py` inputs — the one-off that produced today's
  synthetic `MCQ`/`R1`/`R2` routes — and all of them are deleted together at
  cutover, once every module's real bank file has landed and the synthetic
  routes are purged (see `docs/OPERATIONS.md` §16).
- **Keep the two app↔script mirrors in lockstep with
  `web/src/lib/quiz/parts.ts`**: `answered.py` (the soft-complete commit
  gate) syncs via the SHARED fixtures
  `web/src/lib/quiz/fixtures/answered-fixtures.json` — add cases there,
  never as parallel lists — and `grading.py` (normalization/Accept/per-kind
  grading) must agree exactly or the seeder's re-grade diverges from the
  app's commit grades. Same lockstep idea for the access-code alphabet in
  `import_roster.py` ⇄ `web/src/lib/core/identity.ts`.
- **Re-seeding is safe** (idempotent upserts); `seed_core.py` never touches
  `sections.enrollment_open` unless you pass `--write-enrollment-open`
  (`import_core.py` always writes it — export first so edits round-trip).
- **Preview students are excluded everywhere.** The two instructor preview
  students (`students.preview_owner IS NOT NULL` — see
  `development/shared/PREVIEW_MODE_PLAN.md`) never appear in `export_students.py`,
  `export_grades.py`, or `pull_responses.py` output (grading copies AND
  `--participation`), and `provision_week.py` skips them. `seed_debug_codes.py`
  and the synthetic `debug` section were retired with preview mode
  (2026-07-07; the 2026-07-06 audit's KEEP verdict is superseded) — the rows
  live only in git history.
