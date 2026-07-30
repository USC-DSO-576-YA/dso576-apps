---
name: sample-quizzes-shipped
description: "Sample-quizzes ladder SHIPPED 2026-07-29 — S/E/R model, admin sample-settings card, bank-cutover weld"
metadata: 
  node_type: memory
  type: project
  originSessionId: bd2eea0c-ce6b-4528-b097-18f6921d64f4
---

The practice-quiz "Sample quizzes" model shipped to prod 2026-07-29 (dso576-apps; design: `development/shared/SAMPLE_QUIZZES_PLAN.md` v2, 3-lens reviewed; log: `development/log/2026-07-29-sample-quizzes.md`).

Key semantics (needed when touching quizzes/analytics/banks):
- `modules.required_count` (seed Σ draws) = **per-sample size S**, NOT the homework target. Homework/participation target R = min(S × expected_samples, pool). Draws size ONE sample; "count 0 = practice-only route" is retired (route-rotation dealer makes all routes homework-eligible).
- App-owned `modules.expected_samples` (existing rows grandfathered at 1; default 6 for new rows) + `sample_size_override` — runtime-editable via /admin Quizzes tab "Sample quiz settings" card; re-seeds preserve them. Quiz 1 is flipped to (override 2, E 6, R 12).
- **Bank-cutover weld (per-module time bomb):** re-seeding a module with shrunken Σ draws while expected_samples=1 silently collapses R (10→2). Seed new bank + set expected_samples=6 + clear the override in ONE operation (OPERATIONS §2b; seeder warns). Complements the [[quiz-parts-model]] cutover checklist.
- Single source of math: `web/src/lib/quiz/samples.ts`; offline mirror `effective_required()` in `scripts/pull_responses.py`. Seeder gained `--data-dir` to validate course-contents banks in place.
