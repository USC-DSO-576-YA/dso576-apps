---
name: quiz-parts-model
description: Parts-model quiz + ICW code fields are SHIPPED to prod; bank handoff runs through QUIZ_BANK_SPEC + QUIZ_BANK_GENERATION docs
metadata: 
  node_type: memory
  type: project
  originSessionId: 1fcebba3-2c2f-4ee2-8cbe-80d797015baa
---

**Shipped 2026-07-23/24, live at https://dso576.vercel.app** (all
verified end-to-end incl. Chrome): the practice quiz runs the six-kind
parts model (choice, multi_select, table, blanks, text, code); the
in-class app has a "Code (Python)" field kind (paper-coding: type
without running, paste blocked, draft copyable from /me later) and
quiz-consistent inputs-box copy rules. Design + build records:
`development/log/2026-07-23-quiz-parts-model-plan.md`,
`…-parts-model-implementation.md`, `…-icw-inputs-copy-and-code-fields.md`,
`2026-07-24-bank-generation-prompt.md`.

**Content handoff (the live workflow):**
- Format contract: `docs/QUIZ_BANK_SPEC.md` + `data/quiz.schema.json`.
- Bank EXPANSION (new questions from finalized samples): the reviewed
  parameterized prompt in `docs/QUIZ_BANK_GENERATION.md` — Peng fills
  its parameter table and hands it to the content agent. Content agent
  is dry-run-only (never gets DATABASE_URL); Peng reviews the report,
  seeds, previews. Unsupported question shapes come back as
  "capability requests" (implementation prompts for the apps side) —
  never force-fitted.
- Never write to the course_contents repo from apps-repo sessions.

**Current DB content is placeholder** (legacy routes MCQ/R1/R2 + a
29-question real-bank QA slice on practice-only routes). Bank samples
and question types are STILL BEING FINALIZED by Peng — don't treat
current content as canonical. At real-bank cutover: OPERATIONS.md §16
checklist (DB purge + file-strip must be ONE atomic commit + immediate
seed, else the next seed resurrects placeholders).

**Open follow-ups (small):**
- multi_select rows only toggle on the checkbox itself (radio rows
  toggle anywhere) — wrap in a label for parity.
- "Next →" disabled-until-commit (by design, QuizRunner.tsx:147) is
  visually subtle.
- ICW code field not yet eyeballed in a LIVE session (needs an
  instructor-opened session; seed example `code-example-first-even`).
- Bank-generation tooling backlog (QUIZ_BANK_GENERATION.md tail):
  verify_bank.py, seeder immutability guard, given-cell leak lint,
  bank stats script, legacy-namespace guard.

Gotchas: `resolveStudentByCode` UPPERCASES codes and the UI field caps
at 8 chars — test codes must be 8-char uppercase. Vercel preview URLs
are SSO-walled; verify on prod (Peng approves) or localhost prod build
(`next start` — dev-mode HMR keeps Chrome-extension injection from
reaching document_idle).

Related: [[linux-chrome-injection-broken]], [[review-gated-artifacts]],
[[delegate-bounded-edits]], [[commit-after-checkpoints]]
