# 2026-07-29 — Quiz 1 bank cutover (issue #1) + ICW import (issue #2)

## The bank
51-question production bank authored from 01-quiz-samples.md (20 exemplars +
31 new), organized into 12 slot-groups "01".."12" (one family × difficulty
band each, ≥4 interchangeable items) so the rotation dealer's pass 1 IS the
blueprint: sample k = slots 2k−1/2k, each family exactly twice in the
required 6 samples, comparable difficulty per sample. Review-gated: four
independent lenses (fidelity/scope, variety/guessability, design/blueprint/
spec, execution truth), 27-fix revision pass, final independent
re-verification 857/857 assertions, GO. Master:
course_contents/modules/01-onboard/quiz-01.json ≡ data/quiz-01.json
(d16a83f / 6421c05). App-bank deltas appended to 01-quiz-samples.md.

## The cutover (prod, in order)
1. 202617_question_retirement applied via psql; check_rls + check_deident
   passed; marker stamped.
2. Deploy (retirement filters live before any retirement).
3. `seed_questions.py --module quiz-01 --replace-bank`: 151 legacy rows
   retired (retired_on stamped, sources archived under
   zz-retired-20260729-<id8>/), 51 inserted; required_count now 2.
4. OPERATIONS §2b weld: sample_size_override cleared via the admin card
   (S tracks the seed), expected_samples kept at 6.
5. Verified live with a fresh preview attempt: pool 51, S 2, E 6, R 12,
   samples 1–6 = [01,02][03,04][05,06][07,08][09,10][11,12], extras cycle
   to pass 2, zero legacy content. Admin card: K=26 supported.
6. ICW seed imported via /api/admin/class/questions/import (9 rows incl.
   the five m01-* items).

## Open for Peng
- Pacing-doc arithmetic: course_pacing.md still promises six 10-question
  draws ≈90 min; live model is 6×2=12 questions ≈45–60 min. Either raise
  expected_samples (E=12 → R=24 ≈100 min) or amend the pacing paragraph.
- Issue #3 items 2–3 (BRIGHTSPACE_URL confirm; landing flip date).
- Samples-doc exemplar Q01/Q02 dead-trap note (deltas section) — the doc's
  own exemplars carry the non-discriminating (bool)*b**e shape.
