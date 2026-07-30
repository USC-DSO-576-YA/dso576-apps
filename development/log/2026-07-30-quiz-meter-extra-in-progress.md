# Quiz meter: in-progress sub-state past E_eff

QA found the sample-quizzes meter went silent while an extra sample was
half-done (1 of extra-sample-7's 2 questions committed → bare "6 of 6 ✓").
Peng's directive: past E the meter should keep the same in-progress
sub-state it has within the required samples.

Change (`web/src/components/quiz/sampleState.ts`, `meterText`): the
in-progress fragment now appends on both sides of the E_eff boundary,
tagged "(extra)" past E (mirroring `questionHeading`), reusing the
existing `deriveSampleUi` fields (no duplicated sample math):

- pre-E (unchanged): `Sample quizzes: 2 of 6 · sample 3 in progress (question 1 of 2)`
- at E, next extra untouched/half-done: `Sample quizzes: 6 of 6 ✓ · sample 7 (extra) in progress (question 2 of 2)`
- extras done + mid-next: `Sample quizzes: 6 of 6 ✓ · +1 extra done · sample 8 (extra) in progress (question 2 of 2)`
- pool fully committed: fragment drops (`Sample quizzes: 6 of 6 ✓ · +4 extra done`) — GenerateMore endgame takes over.

aria-valuetext mirrors the sentence unchanged (`SampleMeter` already
renders `meterText` into both). Tests extended in `sampleState.test.ts`
(mid-extra, extras+mid-next, exactly-at-completion, pre-E unchanged) and
`QuizRunner.test.tsx` (DOM-level QA case + chip/fragment together).
tsc clean, vitest 931 passed, build green. Not committed per instruction.
