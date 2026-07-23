# 2026-07-23 — in-class: copyable inputs box + Code (Python) field kind

Two bounded /class changes, aligning the in-class area with the quiz.

## 1. The provided inputs block is copyable in class

`StudentLive.tsx` `CLASS_ANTI_COPY_RULES` gains `allowCopyCutInInputsBox: true`
(the quiz's existing rule in the shared `useAntiCopy.ts` — the class InputsBox
at StudentLive render is the same shared component carrying `.inputs-box`, so
the rule bites with no other change). Paste is still blocked in answer boxes;
nothing changes while signed out. `useAntiCopy.test.ts` re-pinned: both areas
now allow inputs-box copy/cut.

## 2. `code` field kind for in-class questions

Students can type Python drafts in the same paste-blocked editor the quiz uses
(closed-book paper coding: type without running; own answer copyable out).

- `lib/class/types.ts`, `tally.ts`: field type unions `"text" | "mcq"` →
  `... | "code"`. A code field stores/tallies exactly like text (string value,
  non-empty = answered) — `sessions.ts` and `strip.ts` were already
  kind-agnostic (verified, untouched).
- `lib/class/questions.ts`: `validateField` accepts `"code"` (no choices;
  `size` is **dropped** — the editor auto-grows). New error message:
  `type must be "text", "mcq" or "code"`.
- `questions.seed.json`: one example code question
  (`code-example-first-even`) — the seed doubles as shape documentation.
- `shared/QuestionField.tsx`: renders the shared `CodeAnswer` for
  `type === "code"` (label/required markup identical to text) with a new
  optional `onPasteBlocked` prop; `StudentLive` passes it through to show the
  new `BLOCK.pasteCode` notice. Keyboard ⌘/Ctrl-V in the editor already lands
  on the `pasteCode` message via `decideKeydown` (the editor's textarea is a
  TEXTAREA inside `.code-answer`).
- Admin: `QuestionsTab` gains a "+ Code (Python) field" button, per-field
  header "Code (Python) field", and a `code` bank pill (also on the Live
  Class open list). Monitor per-student responses, the Sessions digest
  (`buildSessionDigest` now includes code fields, tagged with `type`), the
  dossier and `/me` ClassHistory render code answers in a shared mono block
  (`.class-code-resp`, components.css). Projector/CSV/tally needed no render
  change (counts / plain text already).
- Docs: OPERATIONS.md §1 notes the Code (Python) field kind. ARCHITECTURE.md
  doesn't enumerate icw field kinds — untouched.
- Tests: questions/tally/useAntiCopy/liveClass suites extended; new
  `QuestionField.test.tsx` (render + paste-block per kind); ClassHistory
  export + render test in `MePage.parts.test.tsx`.

No schema change (fields live in jsonb snapshots); no DB touched; not
committed/deployed from this session.
