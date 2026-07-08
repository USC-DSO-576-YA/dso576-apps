# 2026-07-07 — Per-question-type registry in lib/quiz

Approved generality improvement ("could have more quiz question types later"):
type-specific branching in `web/src/lib/quiz/` was scattered across ~9 touch
points; it is now data-driven from one registry so a third question type is
one lib entry. **Structure change only — behavior is byte-identical** (all 559
pre-existing tests pass unchanged).

## What changed

- **NEW `web/src/lib/quiz/questionTypes.ts`** — the registry. One
  `QuestionTypeSpec` per type capturing exactly what the two real types
  (`mcq`, `short_answer`) exercise today: download label; owned answer column
  (`selected_choice` vs `answer_text`); commit gate `hasAnswer` (pinned to
  `scripts/answered.py`); `gradeAtCommit` (mcq sync `is_correct`) vs
  `asyncEval` (short-answer LLM pipeline); draft parse/validate (mcq
  `bad_choice` check); client shaping (`clientChoices`, `isCoding`,
  `minAnswerChars`); pool `displayRank` (mcq 0 → SA 1 → coding 2); reveal
  shaping (mcq key/explanations vs SA ideal answer + eval body only when
  "done"). `QuestionType` now DERIVES from the registry keys;
  `types.ts` re-exports it (type-only, no runtime cycle). Deliberately no
  speculative fields.
- **`strip.ts`** — `toClientQuestion` and `buildReveal` dispatch through the
  registry (all-null reveal base + `spec.reveal(...)` merge; eval status
  generic over `spec.asyncEval`). `NEVER_CLIENT` discipline untouched — the
  registry's `RevealSource` cannot even name `rubric`; strip.test.ts pins it
  as before, all 8 tests unchanged and green.
- **`attempt.ts`** — `saveDraft` (registry `parseDraft`), `commitItem`
  (registry `hasAnswer` / `gradeAtCommit` / `asyncEval` for `needs_eval`),
  `evaluateItem` + `forceReevaluate` gate on `spec.asyncEval` instead of
  `type !== "short_answer"`. Inline `"mcq" | "short_answer"` unions replaced
  with `QuestionType`. Today's eval-retry mechanism untouched.
- **`selection.ts`** — `categoryRank` reads `spec.displayRank(topic_group)`.
- **`download.ts`** — heading label from `spec.label`; the per-type Markdown
  body stays an explicit branch (presentation, not worth forcing through).
- **NOT touched** (per scope): `web/src/components/**` (QuizApp's UI switch
  stays a switch — later wave), `scripts/**`, `db/**` (check constraint stays
  two-valued until a third type exists).

## Tests

- NEW `questionTypes.test.ts` (12 tests): registry ids hardcode-match the DB
  check constraint `check (type in ('short_answer','mcq'))` in `db/schema.sql`
  (tripwire for #2 below); generic per-entry invariants (one owned answer
  column, unanswered never commits, exactly one grading path) that a third
  type inherits automatically; full mcq + short_answer entry behavior
  including min-answer-chars clamps and failed-eval body suppression.
- `cd web && npm test`: **59 files, 559 passed / 1 skipped** (the 1 skip is
  the pre-existing llm-config live-key test). `npm run build`: compiled
  successfully.

## Adding question type X now touches

registry entry + its test (`questionTypes.ts`, `questionTypes.test.ts`) ·
DB check-constraint migration · UI switches (`QuizApp.tsx`, history
renderers) · `scripts/seed_questions.py` validation · `scripts/answered.py`
if the answered definition differs · `llm.ts` only if async-graded.
Documented in `docs/EXTENDING.md` §1 "Add a quiz question type".
