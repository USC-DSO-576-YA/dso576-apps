# 2026-07-06 — Consolidation phase 2: quiz area

Plan §10.2. Suite: **119 passed + 1 skipped** (15 files; the skip is the
key-gated live OpenRouter slug check), tsc clean, build clean. Work confined to
`web/`; `practice_quiz_demo/` untouched (folder dies in phase 7).

## Ported (proven code, not rewritten)

- `lib/quiz/`: attempt.ts engine half (ensureAttempt/saveDraft/commitItem/
  evaluateItem + state/reveal helpers) — identity half stayed in core;
  new `loadQuizContext(identity)` replaces the old loadSession; NEW
  `listPastAttempts(studentId)` (batched, committed-only, rubric never
  selected) ready for /me in phase 6. selection, strip (NEVER_CLIENT +
  assertNoNeverClient), types, answered, quizzes, download, clientFetch
  verbatim; llm.ts + llm-config + generate-more-prompt + schedule moved under
  lib/quiz so the layer guard covers them; schedule-db reads core/sections;
  advance.ts = cron half of old admin.ts (roster/progress helpers deferred to
  phase 7, TODO'd).
- API: /api/quiz/{attempt,response,commit,evaluation,download} + NEW
  GET /api/quiz/history. requireStudent first line everywhere,
  assertNoNeverClient on every payload, async eval via after(), self-healing
  pending polls — behavior identical to old routes.
- Cron: /api/cron/advance-sections (CRON_SECRET fail-closed, idempotent,
  cron_health heartbeat) + `web/vercel.json` with ONLY the 7 advance-sections
  schedules (provision cron deleted by design, §6a).
- /quiz UI: QuizApp (from StudentApp 1071→891 lines), PromptView, CodeAnswer,
  InputsBox, styles/quiz.css scoped under .quiz-area.

## Died (by design)

Code-entry screen, pq_code localStorage, silent-SSO bounce + sso URL param
handling, dso576:session event — signed-out /quiz now renders the shared
inline SignInCard. Also removed the hardcoded SECTION_LABEL chip (only knew
Peng's sections; TopBar shows the real label from the DB).

## Test moves

attempt.test.ts identity tests → core/identity.test.ts; sections.test.ts →
core/sections.test.ts; new quiz/attempt.test.ts covers loadQuizContext +
listPastAttempts; selection/schedule tests re-pointed at repo-root data/.
Deps added: react-markdown, remark-gfm, prismjs, react-simple-code-editor.

Next: phase 3 (class area) — icw migration piece FIRST, then /class + APIs,
then delete in_class_work_app/ + copySync.test.ts + its CI entry.
