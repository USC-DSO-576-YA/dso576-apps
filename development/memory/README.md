# Agent memory (repo-resident)

Durable working knowledge for agents on DSO-576, kept IN the repo so it is
versioned and readable from any machine (Peng's rule, 2026-07-30: memories go
in repos by default; local ~/.claude memory holds only pointers here).

- [module-bank-cutover-procedure.md](module-bank-cutover-procedure.md) — the
  exact per-module bank cutover (modules 2–13); read before any bank work
- [sample-quizzes-shipped.md](sample-quizzes-shipped.md) — the live S/E/R
  sample-ladder semantics (required_count = per-sample size!)
- [quiz-parts-model.md](quiz-parts-model.md) — parts model + content-handoff
  workflow
- [no-identities-anonymous-accounts.md](no-identities-anonymous-accounts.md) —
  **the rule**: this repo handles anonymous handle+code pairs only (no rosters,
  names, emails, GitHub usernames), plus the live Fall 2026 pack
- [handle-is-student-visible.md](handle-is-student-visible.md) — students see
  their handle (2026-08-17); the code is still never rendered
- [llm-model-bakeoff.md](llm-model-bakeoff.md) — how to re-pick the OpenRouter
  feedback chain (run the harness, never re-pick from memory); ranking is
  robustness > quality > cost
- [working-conventions.md](working-conventions.md) — how Peng wants agents to
  work here (commits, delegation, review gates, environment)
- [ui-qa-screenshots-not-text.md](ui-qa-screenshots-not-text.md) — browser-QA
  rule: rendering verdicts need pixels

Content-side memory (handouts, archive, stakeholder emails) lives in
`dso576-course-contents/AGENT_MEMORY.md`.
