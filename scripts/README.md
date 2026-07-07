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
uv sync          # create the venv + install deps
```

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
| `import_core.py` | Round-trip import of the same three files from `data/` or an edited export dir (`--from`, optional `--prune`). |
| `export_core.py` | Dump the three core tables to editable files in `scripts/out/` (read-only; feed back via `import_core.py`). |
| `seed_questions.py` | Seed a module's questions + blueprint from `data/<slug>.json` (`--module` or `--all`; validates strata). |
| `enrich_mcq_explanations.py` | Fill `questions.choice_explanations` for MCQs via OpenRouter (resumable; needs `OPENROUTER_API_KEY`). |
| `import_roster.py` | Import a USC roster CSV as authoritative enrollment: upsert students, mint codes, flag absentees (`--dry-run`). |
| `export_students.py` | One-row-per-student CSV: section, instructor, access code, repo status, quiz progress → `out/students.csv`. |
| `export_grades.py` | Per-quiz CSVs from `export_responses`: `out/<slug>/responses.csv` + `summary.csv` (`--module` or `--all`). |
| `pull_responses.py` | Per-student Markdown grading copies (answers + instructor-only keys/rubrics + AI verdicts) → `out/<slug>/`. |
| `check_rls.py` | Guardrail: fail if any public base table has RLS disabled (read-only; `--dry-run` skips the DB). |
| `answered.py` | Library: the single "answered" definition — **must stay in sync with the quiz app's `answered.ts`**. |
| `parsers.py` | Library: parses the Round-1/Round-2 interview banks and converts coding inputs to runnable Python (`uv run python parsers.py <r1.md> <r2.md>` self-tests). |
| `test_answered.py` | Parity tests for `answered.py` — `uv run pytest test_answered.py` (or `uv run python test_answered.py`). |

Support files: `roster.csv` is a **sample** roster (fake `example.edu`
students — swap in a real USC export for `import_roster.py`); `scripts/out/`
is the gitignored output directory; `codes*.csv` / `students*.csv` are
gitignored because they carry access codes.

## Notes

- **Banks location:** `seed_questions.py` reads the interview banks from the
  repo's sibling `../mock interviews/` folder by default; override with the
  `BANKS_DIR` env var or a module's `sources` block in `data/<slug>.json`.
- **Keep `answered.py` ⇄ `answered.ts` in lockstep** — drift silently
  desynchronizes the app's submit gate from instructor grading counts. Same
  for the access-code alphabet in `import_roster.py` ⇄ `web/src/lib/core/identity.ts`.
- **Re-seeding is safe** (idempotent upserts); `seed_core.py` never touches
  `sections.enrollment_open` unless you pass `--write-enrollment-open`
  (`import_core.py` always writes it — export first so edits round-trip).
- **Preview students are excluded everywhere.** The two instructor preview
  students (`students.preview_owner IS NOT NULL` — see
  `development/shared/PREVIEW_MODE_PLAN.md`) never appear in `export_students.py`,
  `export_grades.py`, or `pull_responses.py` output (grading copies AND
  `--participation`). `seed_debug_codes.py` and the synthetic `debug` section
  were retired with preview mode (2026-07-07; the 2026-07-06 audit's KEEP
  verdict is superseded) — the rows live only in git history.
- **Planned extensions** (consolidation plan): `export_core.py`/`import_core.py`
  will gain `calendar.csv` coverage (phase 5); `pull_responses.py` will gain
  participation counts (phase 7).
