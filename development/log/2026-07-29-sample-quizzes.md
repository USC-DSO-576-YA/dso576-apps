# 2026-07-29 — Sample quizzes: the practice ladder + runtime sizing

Design: `development/shared/SAMPLE_QUIZZES_PLAN.md` (v2, 3-lens reviewed +
gate-checked). Decisions settled with Peng in-session; this log records what
shipped.

## What changed

- **Model.** /quiz is now a ladder of "Sample quizzes": the ONE persisted
  per-student pool is chunked into samples of S questions. Required homework
  = the first E samples (R = min(S×E, pool) committed questions); everything
  after is extra practice, same format, numbering continues, "+n extra done"
  chip. `attempts`/`attempt_items` untouched.
- **`modules.required_count` reinterpreted** as the per-sample size S. Two
  app-owned columns (migration `202616_sample_settings.sql`, pure DDL,
  idempotent): `expected_samples` (existing rows grandfathered at 1 → R
  unchanged until adjusted; default 6 for future rows) and
  `sample_size_override` (null = seed's S). Seeder upserts don't touch them.
  `export_responses.is_homework` = `order_index < S × expected_samples`.
- **Selection** (`web/src/lib/quiz/selection.ts`): route-rotation dealer —
  one question per route per pass, routes ascending, per-student shuffle
  within routes; equivalent route sequence for every student. Draws now only
  size a sample + feed seeder checks; "count 0 = practice-only route" retired.
- **Single source of math**: `web/src/lib/quiz/samples.ts` (S, E_eff, R,
  chunk sizing/completion) — server, UI, admin card all go through it;
  offline mirror `effective_required()` in `scripts/pull_responses.py`.
- **Admin**: Quizzes tab gains "Sample quiz settings (per quiz)" backed by
  GET/POST `/api/admin/quiz/sample-settings` (requireAdmin-first; global
  knob, landing_mode precedent) with pool size, "supports K samples" warning,
  and live required-total readout.
- **Student UI**: sample header + in-progress meter (a11y: aria-valuetext),
  transient boundary card (relabeled Next), ONE celebration at the E boundary
  (absorbs the check-in ask; CheckinNudge trigger moved), honest partial
  final sample, GenerateMore endgame, sample-grouped review + Markdown
  download, /me "X of E sample quizzes (+n extra)", full terminology sweep.
- **Seeder**: `--data-dir` flag (validate course-contents banks in place) +
  R-collapse warning (re-seeding a shrunken-draws bank while
  expected_samples=1). Course-contents `modules/01-onboard/quiz-01.json`
  draws → A:1,B:1,C–F:0 (Σ=2), validated; the legacy
  `dso576-apps/data/quiz-01.json` sync stays deferred (known id collisions).
- **Docs**: DATA_MODEL, OPERATIONS §2b (incl. the bank-cutover weld: seed new
  bank + set expected_samples=6 + clear override in ONE step), ANALYTICS,
  EXTENDING, QUIZ_BANK_SPEC/GENERATION, quiz.schema.json draws description,
  OVERVIEW routing row.

## Verification

- web: tsc 0 errors; vitest 900 passed / 1 pre-existing skip; next build ✓.
- scripts: pytest 216+ passed incl. new seeder/pull/export coverage; ruff ✓.
- Rollout: migration → check_rls + check_deident → stamp → deploy → verify →
  flip quiz 1 to (S=2, E=6) via the admin card (NOT in the migration — fresh
  DBs migrate identically; deploy window behavior-identical).
