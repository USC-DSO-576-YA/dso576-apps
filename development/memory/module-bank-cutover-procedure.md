---
name: module-bank-cutover-procedure
description: "The exact procedure for cutting a module's quiz bank over to the sample-ladder model (Peng will author modules 2–13; agents run this)"
metadata: 
  node_type: memory
  type: project
  originSessionId: bd2eea0c-ce6b-4528-b097-18f6921d64f4
---

Peng is recreating the module 2–13 quiz banks himself (2026-07-30); when asked to cut one over, follow this exact procedure (quiz 1 = the worked example, `development/log/2026-07-29-quiz1-bank-cutover.md`):

1. **Author/receive the bank** as `course_contents/modules/NN-slug/quiz-NN.json`: route ids are sortable slot-groups (`"01".."12"` style; slot = one question family × one difficulty band, ≥4 interchangeable same-difficulty items; sample k = slots 2k−1/2k under the rotation dealer), draws = first two slots at count 1, rest declared 0 (Σ = per-sample size). Review-gate content per [[review-gated-artifacts]] (4 lenses incl. an independent execution-truth harness; verdict-neutral companion prompts; balanced option positions).
2. **Validate in place**: `cd dso576-apps/scripts && uv run python seed_questions.py --dry-run --module quiz-NN --data-dir ../../course_contents/modules/NN-slug`.
3. **Copy identically** to `dso576-apps/data/quiz-NN.json`; commit both repos.
4. **Seed with the weld — ONE operation, never piecemeal**: `uv run python seed_questions.py --module quiz-NN --replace-bank` (retires all old rows: `retired_on` stamped, sources archived — NEVER delete), then immediately via the /admin Quizzes-tab sample-settings card: set `expected_samples = 6` and CLEAR any `sample_size_override`. Skipping the E-flip on a grandfathered (E=1) module silently collapses R (seeder warns).
5. **Verify on prod**: admin card shows expected S/E/pool/R; reset the preview attempt and confirm the fresh pool deals slots 01,02 | 03,04 | … with no legacy content.

Target model (Peng, 2026-07-30): **12 required exercises = 6 sample quizzes × 2 questions**; ~90 min is a budget (15/quiz), not a floor. Rebalance option-position keys per bank by authoring — no render-time shuffle ([[sample-quizzes-shipped]]).

**Review pipeline that worked for Q1 (reuse the shape):** Opus generator (reads the module's NN-quiz-samples.md + QUIZ_BANK_SPEC/GENERATION + quiz.schema.json + course_pacing.md) → four PARALLEL independent review lenses: (1) fidelity/scope vs the samples doc + handout taught-set, (2) variety/guessability (shape×trap matrix, option-position + multi-select-contiguity tabulations, trace-required attack), (3) design/blueprint/spec (dealer simulation, per-sample difficulty totals, verdict-leak scan on companion prompts, timing), (4) independent execution truth (fresh harness, NOT the generator's; mutation-test it) → ONE consolidated revision brief → generator revises → resumed execution-truth agent re-verifies → GO. Worked prompts/findings: dso576-apps development/log/2026-07-29-quiz1-bank-cutover.md and 2026-07-30-quiz-qa-bugfixes.md.

**Q2+ caveat:** pandas enters scope at Quiz 2 — execution-truth harnesses must run where pandas is installed (`cd dso576-apps/scripts && uv run python …`), NOT bare python3.

**Prod verification endpoints** (admin cookie via POST /api/auth/admin/login {username:"admin", password: ADMIN_PASSWORD from .env}): GET/POST /api/admin/quiz/sample-settings (S/E/pool/R per quiz), POST /api/admin/preview {section_id} then POST /api/admin/preview/reset {quiz_number, as} → GET /api/quiz/attempt shows the fresh pool's slot order; POST /api/admin/class/questions/import {seed:true} re-imports the ICW seed (needed after any questions.seed.json deploy).
