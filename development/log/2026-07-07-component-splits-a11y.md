# 2026-07-07 — Component splits (quiz / roster / live-class) + quiz a11y

## Why

The three biggest client components (QuizApp.tsx ~1012 lines, RosterTab.tsx
~969, LiveClassTab.tsx ~695) each held 6–12 inner components/helpers. Split
them mechanically (identical JSX/logic) and, in the same batch, closed the
quiz accessibility gaps by porting the /class patterns.

## Splits (behavior unchanged)

- `web/src/components/quiz/QuizApp.tsx` → thin entry (default export
  unchanged; `/quiz` page still imports it) + new files in the same dir:
  `QuizRunner.tsx` (runner + ProgressMeters), `QuestionCard.tsx`,
  `AnswerInput.tsx`, `Reveal.tsx`, `ReviewSummary.tsx`, `extras.tsx`
  (Toast / DownloadButton / GenerateMore), `messages.ts` (ERROR_MESSAGES,
  BLOCK_MESSAGES, blockHandlers, Notice). The components now use the
  identical client types from `@/lib/quiz/types` instead of re-declaring
  them locally (they had drifted into duplication).
- `web/src/components/admin/RosterTab.tsx` → main tab + `roster/` subdir:
  `EnrollmentPanel.tsx`, `AddStudentCard.tsx`, `ImportCard.tsx`,
  `StudentRow.tsx` (owns SECTION_MOVE_WARNING; re-exported from RosterTab so
  `RosterTab.test.ts` is untouched), `CodeCell.tsx`, `helpers.ts` (MASK,
  CHIP_DEFS, checkinRank/Dot, fmtAge/Rate, errorText), `types.ts`.
- `web/src/components/admin/LiveClassTab.tsx` → main tab (~420 lines) +
  `McqTally.tsx`, `LaunchCard.tsx` (preview + run name + time limit; launch
  state stays lifted in the tab), `SessionsCard.tsx` (sessions table + CSV),
  and `liveClass.ts` (all shared types, PRESETS, fmtRemaining,
  defaultRunLabel, toPreviewField).
- `SaveIndicator.tsx` promoted `components/class/` → `components/shared/`
  (now used by /quiz too); its CSS moved `class.css` → `components.css`
  scoped `.work-area` (`.saveind`, `.retry-toast`, `button.small-btn`) —
  renders identically in /class.

## Quiz a11y (the only behavior changes)

- Reveal container: `aria-live="polite"` + `tabIndex={-1}`; QuestionCard
  moves focus to it on commit (only for a commit made this visit, never on
  reload). Pending → done/failed and AI-feedback arrival are announced.
  `.reveal:focus { outline: none }` (programmatic focus only).
- Autosave indicator: the shared SaveIndicator (Saving… / Saved ✓ / error +
  Retry) now renders under the quiz answer input, driven by the existing
  debounced draft-save path (700 ms short-answer debounce / immediate MCQ).
- MCQ radiogroup is labelled by the question prompt
  (`aria-labelledby` → `quiz-prompt-<qid>`) instead of "Answer options".
- `.work-area .choice` gets `min-height: var(--tap-target)` (44px touch
  target; both quiz + class MCQ rows, reveal states unaffected).

## Tests

- New: `quiz/QuestionCard.test.tsx` (jsdom — radiogroup labelled by prompt;
  reveal is a polite live region and receives focus after commit),
  `admin/roster/helpers.test.ts` (chips, check-in ranks, fmtAge/fmtRate,
  errorText), `admin/liveClass.test.ts` (fmtRemaining, defaultRunLabel,
  toPreviewField).
- Full run: 69 files / 624 passed (1 skipped), `npm run build` green,
  `tsc --noEmit` clean.

## Docs

- `docs/EXTENDING.md` §"add a question type": pointed the UI step at
  `AnswerInput.tsx` / `Reveal.tsx` (was QuizApp.tsx).
