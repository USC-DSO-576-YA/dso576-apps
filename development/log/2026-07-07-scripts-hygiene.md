# 2026-07-07 — Python pipeline hygiene batch (scripts/, data/banks, CI)

One reviewed batch over the offline pipeline. No web/ changes; no live-DB runs
(everything verified via pytest, ruff, and the no-DB `--dry-run` modes).

## What changed

- **ruff**: dev dep + lean config (`E,F,W,B`, line 100, py311) in
  `scripts/pyproject.toml`; `ruff check` step added to the CI scripts job.
  Fixed the findings (2 unused imports, 4 long lines) — no wholesale reformat.
- **uv.lock un-ignored**: removed from both `scripts/.gitignore` and the root
  `.gitignore`; `scripts/uv.lock` is now tracked (lock verified current).
- **`load_quiz_schedule` deduped**: one canonical, directory-parameterized
  loader in `seed_core.py` (default `data/`); `import_core.py` imports it.
- **`import_roster.py` safety**: prints a full change plan (inserts, changed
  fields per student, flag-absent list, codes to mint) and requires y/N
  confirmation (`--yes` for non-interactive); dumps the pre-change rows of
  every to-be-mutated student to `backups/roster-<ts>.json` (repo root,
  gitignored) before writing; `--restore <backup.json>` re-applies
  name/section_id/on_roster by student id (the undo — inserts are listed in
  the backup but never deleted). All writes stay in one transaction.
- **Banks vendored**: the two bank files actually referenced by the modules
  (`general/general-sample.md`, `whiteboard-coding/whiteboard-coding-sample.md`)
  copied into `data/banks/` (relative paths preserved); `BANKS_DIR` default is
  now `data/banks/` (env override kept). CI now runs
  `seed_questions.py --dry-run --all` (possible only with in-repo banks).
- **Rubric probe trim** (`parsers._fold_rubric`): grading-notes sections keep
  grading guidance but drop interviewer follow-up probes (R1 "Follow-ups: …"
  runs; R2 quoted-question bullets) and the bank's end-of-set trailer.
  ~23% fewer rubric chars sent to the grader per eval. Next real seed revises
  every short-answer rubric → automatic eval_cache purge (expected, pre-term).
- **`seed_questions.py` generality**: MCQ `type` respected + validated
  (unknown → loud error), choices relaxed to 2–6 (was exactly 4). Namespaced
  source ids (e.g. `Q14-MCQ-01`) documented in EXTENDING §1 (already accepted
  by code).
- **Dead `verdict` removed (Python side)**: `er.verdict` / `ai_verdict` /
  `sa_*` verdict tallies dropped from `pull_responses.py` + `export_grades.py`
  (the app stores only `{feedback_markdown}`; the column was always null).
  The DB column drop lands in a separate follow-up migration.
- **Tests added** (all pure, no DB): `test_seed_core.py` (validate +
  quiz-schedule loader), `test_import_roster.py` (CSV parsing/normalization +
  change plan), `test_parsers.py` (probes excluded, grading notes retained).
  Suite: 15 passed; `ruff check` clean.
- **Sample `roster.csv`** fixed to use real `section_number`s (16314/16313) so
  the documented `--dry-run` works again.
- **Docs**: OPERATIONS §4–6 (import → verify plan → confirm → lock; undo
  flow), EXTENDING §1, OVERVIEW routing rows, scripts/README (banks location,
  new tests, checks).

## Verified correct as-is (review item)

The "LEFT-join sections in grade export" concern: the grade/grading-copy
reader (`pull_responses.iter_student_grading`) uses INNER joins +
`sec.is_real` + preview exclusion — correct. The LEFT joins are in
`export_students.py` only, and are intentional: the reminder/code-lookup list
must include not-yet-sectioned students.
