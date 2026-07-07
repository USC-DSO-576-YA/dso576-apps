# 2026-07-06 — `scripts/` audit (consolidation phase 1, plan §5c)

Audit of the repo-root `scripts/` Python pipeline (just git-mv'd from
`practice_quiz_demo/scripts`). Each plan verdict was verified against the actual
code, dead scripts deleted (`git rm`), and the keepers given a consistency pass
(argparse + `--help`, module docstrings, all env/DB access via `db.get_engine()`).
No behavior changes beyond the two move-fixes noted below. Not committed.

## Verdict table

| File | Verdict | Rationale |
|---|---|---|
| `db.py` | KEEP | Shared engine/env plumbing; all scripts route through it. Fixed stale comment (`REPO` is now the repo root, not `practice_quiz_demo/`) and documented the dual `.env` lookup (scripts/.env then repo-root .env). |
| `seed_questions.py` | KEEP | Seeds module questions + blueprint from `data/<slug>.json`; idempotent upserts; validates strata. **Move-fix:** default `BANKS_DIR` was `REPO/../../mock interviews`, which resolved to `development/mock interviews` pre-move but overshot to `dso576/` post-move — corrected to `REPO/../mock interviews` (same target as before the move). |
| `seed_core.py` | KEEP | Upserts instructors/sections/quiz_schedule from `data/*`; `--dry-run` validated OK against the checked-in files (2 instructors, 6 sections, 39 schedule rows). `enrollment_open` write-guard intact. |
| `import_core.py` | KEEP | Round-trip importer reusing seed_core's upserts + `--prune`; `--dry-run` validated OK. |
| `export_core.py` | KEEP | Read-only dump of the 3 core tables to `scripts/out/`; inverse of import_core. |
| `import_roster.py` | KEEP | Authoritative USC-roster import (normalized-email upsert, scoped `on_roster` reconciliation, no deletes). Depended on `seed_roster.ensure_code` — code-gen (`ALPHABET`/`CODE_LEN`/`generate_code`/`ensure_code`) moved in verbatim so seed_roster could be deleted; sync note with `web/src/lib/codes.ts` carried over. |
| `export_students.py` | KEEP | One-row-per-student reminder/lookup CSV (codes, repo status, quiz progress); local-only, gitignored output. |
| `export_grades.py` | KEEP | Per-quiz responses.csv + summary.csv from the `export_responses` view; v2 records-only export. |
| `pull_responses.py` | KEEP | Per-student Markdown grading copies; shares `iter_student_grading` with export_grades. |
| `check_rls.py` | KEEP | RLS guardrail (read-only); ran live — **passed** (every public base table has RLS enabled). |
| `seed_debug_codes.py` | ~~KEEP~~ **SUPERSEDED → DELETED 2026-07-07** | Original verdict: DEBUG-01..13 pinned-quiz codes; idempotent; argparse added. Superseded by the preview-mode piece (`development/shared/PREVIEW_MODE_PLAN.md`, `development/log/2026-07-07-preview-mode.md`): the debug section + its 13 students are deleted by the migration and replaced by two per-instructor preview students (`students.preview_owner`). Script `git rm`'d; recover from git history if ever needed. |
| `enrich_mcq_explanations.py` | KEEP | Fills `questions.choice_explanations` (seed_questions doesn't write it); resumable. **Found:** it imports `requests`, which was not declared in pyproject — added `requests>=2.31` to dependencies. |
| `answered.py` | KEEP (lib) | Single "answered" definition; must mirror the quiz app's `answered.ts` (still at `practice_quiz_demo/web/src/lib/answered.ts` until the consolidated `web/` lands — docstring updated to say so). |
| `parsers.py` | KEEP (lib) | R1/R2 bank parsers + coding-input→Python conversion for seed_questions. Self-test run against the real banks: R1 56 + R2 58 questions, OK. |
| `test_answered.py` | KEEP (tests) | Parity tests. Had no pytest-collectable test (pytest exited "no tests ran") — added `test_answered_parity()`; standalone `main()` kept. `pytest>=8` added as a dev dependency group. |
| `seed_roster.py` | **DELETED** | Superseded by `import_roster.py` (plan verdict confirmed: v2 self-signup + roster import replace the mint-from-local-CSV flow). Its still-live code-gen helpers were moved into import_roster.py first. |
| `grade_and_email.py` | **DELETED** | Already a retired v2 stub that only printed "RETIRED" and exited 2 (grading/feedback moved in-app). Email path dropped per plan. |
| `email_template.md` | **DELETED** | Only consumer was grade_and_email.py. |
| `skills-lock.json` | **KEEP (deviation from plan)** | Plan said delete *if orphaned* — it is **not** orphaned: it is the hash lockfile for the two vendored agent skills in `scripts/.agents/skills/` (`supabase`, `supabase-postgres-best-practices`), both present and git-tracked. |
| `roster.csv` | KEEP (sample) | **Not real student data**: 10 fictional names with `@example.edu` emails and `mon_wed`/`tue_thu` sections — the sample input for the old seed_roster flow, still useful as a shape reference. Left in place; README now labels it a sample. Note: its `name,email,section` columns are NOT the USC-export shape import_roster.py expects (`section` must be a USC section *number*). |
| `pyproject.toml` | KEEP (updated) | Renamed `dso576-practice-quiz-scripts` → `dso576-scripts`; description updated; removed the `api`/`openai` optional extras (existed only for grade_and_email); added `requests` dep + `dev = ["pytest>=8"]` group. |
| `README.md` | KEEP (rewritten) | Was heavily v1-stale (seed_roster/grade_and_email pipeline, `--app-link`, email-LLM provider section). Rewritten: setup + one line per surviving script + sync/safety notes. |
| `.gitignore` | KEEP (touched) | Comment referenced seed_roster; added `.pytest_cache/`. |
| `.agents/` | KEEP | Vendored Supabase agent skills (tracked); paired with skills-lock.json. |

## Deletions done

- `git rm -f`: `seed_roster.py`, `grade_and_email.py`, `email_template.md`.
- Untracked artifacts removed from disk: `__pycache__/`, `.pytest_cache/`,
  `.venv/` (recreated clean by `uv sync`), empty stray `out/` dir.
- Nothing else was a committed build artifact (`uv.lock`, `.venv`, `out/`,
  `codes*.csv`, `students*.csv` are all gitignored; verified via
  `git ls-files` / `git status --ignored`).
- `skills-lock.json` deliberately NOT deleted (see table).

## Refactor summary (consistency pass — no logic restructuring)

- **argparse + `--help` everywhere:** added argparse to `seed_debug_codes.py`
  (the only CLI without it); added `description=` to the four parsers that
  lacked one (`seed_questions`, `export_grades`, `pull_responses`,
  `enrich_mcq_explanations`).
- **One dry-run flag:** canonicalized on `--dry-run`; `check_rls.py`,
  `export_core.py`, `export_students.py` (which used `--dry`) now accept both
  (`--dry` kept as an alias — nothing in the repo/CI invoked it, but cheap).
- **Docstrings:** every script already had one; stale references updated
  (db.py paths, answered.py/test_answered.py `answered.ts` location,
  import_roster code-gen provenance).
- **Env loading:** unchanged and already consistent — only `db.get_engine()`
  reads `DATABASE_URL` (scripts/.env, then repo-root .env).
- **Move-fixes (behavior-preserving vs pre-move):** `BANKS_DIR` default in
  seed_questions.py (see table); db.py `REPO` comment.
- **import_roster.py** absorbed `ALPHABET`/`CODE_LEN`/`generate_code`/
  `ensure_code` verbatim from the deleted seed_roster.py.
- **test_answered.py** gained a pytest-collectable `test_answered_parity()`.

## Verification (all green)

- `uv sync` — clean venv, `requests` + `pytest` resolved into `uv.lock`.
- `uv run pytest test_answered.py` → **1 passed**; standalone
  `uv run python test_answered.py` → all 8 cases OK.
- `--help` smoke test on all 11 CLI scripts → OK.
- No-DB dry runs: `seed_core --dry-run`, `import_core --dry-run`,
  `check_rls --dry-run` (and `--dry` alias), `export_core --dry-run`,
  `export_students --dry-run` → OK (core files validate: 2/6/39 rows).
- `uv run python parsers.py <r1> <r2>` against the real banks → 56 + 58
  questions, self-test OK.
- `uv run python check_rls.py` (live, read-only) → **RLS check passed**.
- No write scripts (`seed_*`, `import_*`, `enrich_*`) were executed against
  the DB.

## Noted future extensions (NOT implemented — plan §5c/§10)

- Phase 5: `export_core.py` / `import_core.py` gain `data/calendar.csv`
  coverage (→ `calendar_sessions`).
- Phase 7: `pull_responses.py` gains participation counts (replaces the
  separately-planned `export_participation.py`).
- Later: new `scripts/provision_week.py` (plan §6a power path) will join the
  pipeline.
