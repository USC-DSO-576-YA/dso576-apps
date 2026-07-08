# 2026-07-07 — offline-machinery batch (scripts + quiz eval internals)

Eight verified review findings, implemented together. Not committed (batch
policy tonight); no live-DB runs — pytest/ruff + documented no-DB dry-runs only.

1. **seed_questions.py validation gaps** — MCQ choices now require unique
   non-empty ids and non-empty text; `difficulty` must be an integer 1..4
   (all sources, banks included); `quiz_number` must be an integer 1..13
   (checked in `load_module_config`, so `--dry-run` catches it). Limits live
   in one place (`DIFFICULTY_MIN/MAX`, `QUIZ_NUMBER_MIN/MAX`);
   `data/_module-template.json` documents them. New `test_seed_questions.py`.
2. **eval_cache invalidation ignored `inputs`** — buildMessages puts [INPUTS]
   in the graded prompt, but the seeder only compared prompt/ideal/rubric.
   Snapshot + comparison now include `inputs` (pure `revised_sources()`
   helper, tested). `docs/DATA_MODEL.md` revision rule updated.
3. **Prompt provenance** — new `promptVersion()` in `web/src/lib/quiz/llm.ts`
   (12-hex sha256 of system prompt + rubric + ideal answer); stored inside
   `ai_evaluation` on success `{feedback_markdown, prompt_version}` AND in the
   failure marker. Server-only: the reveal rebuilds the payload with
   `feedback_markdown` alone — pinned in `strip.test.ts`; eval_cache rows
   stay `{feedback, model}` only (pinned in `attempt.test.ts`).
4. **enrich_mcq_explanations.py** — per-question `MODEL_FALLBACKS` chain
   (old default first, then the app's eval chain); `--model X` = single-model
   run. A run where EVERY pending row failed now exits 1 with a loud ERROR
   (was a quiet "Done"). Pure `summarize_run()` + fallback tested
   (`test_enrich_mcq_explanations.py`).
5. **`--dry-run` for export_grades.py + pull_responses.py** — prints the
   resolved plan (module/all/participation) and exits before any DB
   connection; `--dry` alias, matching check_rls/export_core/export_students.
6. **import_roster `--restore --delete-inserts`** — restore can now also
   delete the students that import inserted (backup's `inserted_emails`),
   ONLY where the student has no committed attempt_items and no
   icw_submissions; the guard is re-checked inside the DELETE's SQL and
   skips are printed with reasons. Pure `partition_insert_deletions()`
   tested. `docs/OPERATIONS.md` §roster updated.
7. **Redundant `sources` blocks removed** from all 13 `data/quiz-NN.json`
   (each restated the computed defaults verbatim — verified, and
   `seed_questions.py --dry-run --all` parses identically). Template now says
   omitted = default and shows an override example instead.
8. **`.github/workflows/llm-slug-check.yml`** — weekly cron + manual
   dispatch running ONLY `vitest run llm-config` with the
   `OPENROUTER_API_KEY` repo secret; fails loudly if the secret is missing
   (the test would otherwise self-skip green). Secret must be added on
   GitHub (noted in the workflow header + OPERATIONS env table).

Checks: `uv run pytest` 35 passed; `uv run ruff check .` clean;
`seed_questions.py --dry-run --all` green; `cd web && npm test` 647 passed.
`npx tsc --noEmit` shows one pre-existing error in `src/lib/hw/homework.ts`
(file owned by the other agent tonight — not touched here).
