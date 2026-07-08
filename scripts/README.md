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

> `DATABASE_URL` points at the **live prod DB**. The `seed_*`, `import_*`, and
> `enrich_*` scripts write to it — run them deliberately. `export_*`,
> `pull_responses.py`, and `check_rls.py` are read-only on the DB.

## Scripts

| Script | One line |
|---|---|
| `db.py` | Shared plumbing (imported, not run): loads `.env`, builds the SQLAlchemy engine from `DATABASE_URL`. |
| `seed_core.py` | Upsert instructors / sections / quiz_schedule from `data/*` (no deletes; `--dry-run` validates only). |
| `import_core.py` | Round-trip import of the same four files (incl. `calendar.csv`) from `data/` or an edited export dir (`--from`, optional `--prune`). |
| `export_core.py` | Dump the core config to four editable files (`instructors.json`, `sections.json`, `quiz_schedule.csv`, `calendar.csv`) in `scripts/out/` (read-only; feed back via `import_core.py`). |
| `seed_questions.py` | Seed a module's questions + blueprint from `data/<slug>.json` (`--module` or `--all`; validates strata; `--dry-run` validates only; auto-invalidates stale `choice_explanations` + `eval_cache` on revision). |
| `enrich_mcq_explanations.py` | Fill `questions.choice_explanations` for MCQs via OpenRouter (resumable; needs `OPENROUTER_API_KEY`; tries a model fallback chain per question; exits non-zero if EVERY pending row failed). |
| `import_roster.py` | Import a USC roster CSV as authoritative enrollment: prints a change plan + asks to confirm (`--yes` to skip), backs the affected rows up to `backups/` first, then upserts students, mints codes, flags absentees (`--dry-run`; undo via `--restore <backup.json>`, add `--delete-inserts` to also delete inserted students that have no committed work). |
| `provision_week.py` | Provision one homework week's per-student GitHub repos for a section (offline twin of the admin "Provision week NN" button; needs `GITHUB_PROVISION_TOKEN`; `--dry-run` needs neither token nor GitHub). |
| `export_students.py` | One-row-per-student CSV: section, instructor, access code, repo status, quiz progress → `out/students.csv`. |
| `export_grades.py` | Per-quiz CSVs from `export_responses`: `out/<slug>/responses.csv` + `summary.csv` (`--module` or `--all`; `--dry-run` prints the plan, no DB). |
| `pull_responses.py` | Per-student Markdown grading copies (answers + instructor-only keys/rubrics + AI feedback) → `out/<slug>/` (`--dry-run` prints the plan, no DB). |
| `check_rls.py` | Guardrail: fail if any public base table has RLS disabled (read-only; `--dry-run` skips the DB). |
| `answered.py` | Library: the single "answered" definition — **must stay in sync with the app's inline answer gate in `web/src/lib/quiz/attempt.ts` (commitItem)**. |
| `parsers.py` | Library: parses the Round-1/Round-2 interview banks and converts coding inputs to runnable Python (`uv run python parsers.py <r1.md> <r2.md>` self-tests). |
| `test_answered.py` | Parity tests for `answered.py` — `uv run pytest test_answered.py` (or `uv run python test_answered.py`). |
| `test_seed_core.py` / `test_seed_questions.py` / `test_import_roster.py` / `test_enrich_mcq_explanations.py` / `test_parsers.py` | Pure-function tests (no DB): core-config validation + schedule CSV loader; module/MCQ validation + eval-cache revision detection; roster CSV parsing + the import change plan + the delete-inserts guard; the enrich fallback chain + run summary; rubric folding / probe trimming. `uv run pytest` runs everything. |

Support files: `roster.csv` is a **sample** roster (fake `example.edu`
students — swap in a real USC export for `import_roster.py`); `scripts/out/`
is the gitignored output directory; `codes*.csv` / `students*.csv` are
gitignored because they carry access codes.

## Notes

- **Banks are per week and need-driven:** `seed_questions.py` reads a quiz's
  short-answer banks from `data/banks/<slug>/round1.md` + `round2.md` (see
  `data/banks/README.md` — the canonical entry point — for the convention; a
  README alone doesn't count, only the round files do), but a module only
  REQUIRES the banks its blueprint draws from: an MCQ-only week needs no
  round files, a short-answer-only week needs no `mcqs-<slug>.json`. A
  missing NEEDED round file falls back to the shared PLACEHOLDER banks
  (`data/banks/general/general-sample.md`,
  `data/banks/whiteboard-coding/whiteboard-coding-sample.md` — vendored
  2026-07 from the old sibling "mock interviews" repo, slated for deletion
  once every week has real content) with a loud per-quiz warning + an
  end-of-run count of quizzes still on placeholders; a missing needed mcqs
  file is a hard error. An explicit `sources` entry in `data/<slug>.json`
  beats everything (a missing explicit path is a hard error); the bank root
  is overridable with the `BANKS_DIR` env var.
- **Keep `answered.py` ⇄ the commit gate in `web/src/lib/quiz/attempt.ts` in
  lockstep** (the `hasAnswer` check inside `commitItem`; there is no separate
  `answered.ts` anymore) — drift silently desynchronizes the app's submit
  gate from instructor grading counts. Same for the access-code alphabet in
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
