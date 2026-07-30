# 2026-07-30 — four live-QA quiz bugs (draft-save race, reveal clarity, inline markdown, orphaned separators)

Live QA on prod surfaced four student-facing quiz bugs; all fixed in `web/`.

## 1. Draft-save race lost picks (MAJOR, data loss)

`QuestionCard` fired one POST to `/api/quiz/response` per pick click with no
serialization: two rapid multi_select clicks put two CONCURRENT saves on the
wire (`["i5"]`, then `["i5","i9"]`), and when they landed out of order the
server kept the stale singleton. `doCommit` only flushed the (already empty)
`pending` map — it never awaited in-flight saves — so commit graded the stale
server draft. Verified in prod: `{"a":["i5"]}` stored for a student who picked
both options.

Fix (`web/src/components/quiz/QuestionCard.tsx`): a `saveChain` ref serializes
every draft save (each queues behind the previous), and `doCommit` awaits the
full chain — queued and in-flight — before POSTing `/api/quiz/commit`. The
700ms debounce for typed kinds, `keepalive`, saveStatus transitions and retry
semantics are unchanged. Tests: `QuestionCard.test.tsx` — rapid pick saves
serialize (second POST not issued until the first resolves; last value wins),
and commit blocks on an in-flight save.

## 2. Missed pick wore the picked-answer ✓ (MAJOR, reveal clarity)

In the multi_select reveal a CORRECT option the student did NOT pick rendered
with the same green ✓ as one they did pick — QA read a missed pick as full
credit. `MultiSelectPart` reveal now has three states: picked+correct (green ✓,
"your pick"), correct-but-missed (hollow ○, amber `.choice.correct-missed`,
"correct, you didn't select it"), picked+wrong (red ✗). `ChoicePart` had the
analogous ambiguity (which row was mine when I picked wrong?) — its reveal now
tags the student's pick with "your pick".

## 3. Inline backticks rendered literally (MAJOR)

Option labels ("`git pull`"), blanks answer-summary lines ("`r` = ✓6 · type
✓int") and per-choice rationale texts rendered backticks as literal characters
while full prose blocks went through PromptView. Fixed with the existing
sanctioned inline renderer `InlineText` (backtick spans → `<code>`, everything
else plain text — no dangerouslySetInnerHTML): ChoicePart + MultiSelectPart
labels (input + reveal) and rationales, and BlanksPart PROSE template text.
Code-mode blanks templates stay raw (they are already code).

## 4. Orphaned "·" separators (MINOR)

Multi-blank summary templates author " · " between sub-part fragments
("`r` = {{rv}} · type {{rt}}"). There is no code-side join: the breakable space
before each "·" sat exactly where the wide inline-block blank slots force line
wraps, so narrow screens rendered wrapped lines starting with a stray "· type"
/ "· divides by". BlanksPart prose rendering now binds that space non-breaking
(`" · "` → `" · "`), so the separator stays glued to the fragment it
closes and wrapped lines start with the sub-part label.

Verification: `npx tsc --noEmit` clean, `npx vitest run` 93 files / 926 passed
(1 pre-existing skip), `npm run build` green.

## Re-test resolution (2026-07-30, orchestrator pixel verification)

A second Sonnet re-test reported items 1 (inline code) and 3b (missed-correct
marker) as still failing. Direct screenshot inspection of the live prod
reveal (the exact question from the original report) proves both FIXED and
deployed: option labels/explanations render code chips with no raw
backticks; picked-correct = green ✓ "your pick"; missed-correct = amber row,
hollow ○, "correct, you didn't select it"; overall badge unambiguous. The
re-test FAILs were text-extraction false negatives (accessibility/text dumps
represent <code> content in ways the agent misread). Race fixes (rapid
radio + rapid checkbox → commit) verified PASS by the same re-test. The
"+1 extra done" non-update was a test-script error: the chip counts
COMPLETED extra samples by design; one committed question of a 2-question
extra sample correctly shows no chip.
