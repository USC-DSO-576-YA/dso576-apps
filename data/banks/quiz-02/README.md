# Per-week bank directory — `quiz-02`

Question banks are organized **per week**: each quiz's short-answer banks live
in `data/banks/<slug>/` (this directory is the example for `quiz-02`).

Put the real content here as:

- `round1.md` — the round-1 (general short-answer) bank for this quiz
- `round2.md` — the round-2 (whiteboard-coding) bank for this quiz

**The bank markdown format is specced in [`../README.md`](../README.md)**
(`data/banks/README.md`) — heading structure, field derivation, minimal
examples, the mistakes the parser won't forgive, and the seed workflow.

`scripts/seed_questions.py` resolves a quiz's default sources to these files
first. Until they exist, it falls back to the shared PLACEHOLDER banks
(`data/banks/general/general-sample.md`, `data/banks/whiteboard-coding/whiteboard-coding-sample.md`)
and prints a loud per-quiz warning on every seed/dry-run. A README alone does
NOT count as a bank — only the round files do.

Delete this README when real content lands.
