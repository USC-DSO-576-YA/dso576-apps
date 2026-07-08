# 2026-07-08 — question banks are per week

Peng's directive: "The question banks should be per week." Organization change
only — no new bank file format (the real authoring format is still being
designed in the separate quiz-design repo, which plans hundreds of questions
per quiz, per week).

## What changed

- **Convention:** a quiz's short-answer banks live in `data/banks/<slug>/`
  (`round1.md`, `round2.md`). `scripts/seed_questions.py` now resolves each
  round's default source to the per-week file FIRST; if it doesn't exist, it
  falls back to the shared PLACEHOLDER bank for that round
  (`general/general-sample.md` / `whiteboard-coding/whiteboard-coding-sample.md`)
  and prints a loud per-quiz warning, e.g.
  `WARNING: quiz-05 round1: no per-week bank (data/banks/quiz-05/round1.md) —
  using shared PLACEHOLDER general/general-sample.md`. An explicit `sources`
  entry in `data/<slug>.json` beats both (unchanged), and an explicit path
  that doesn't exist is now a clean hard error (was a raw FileNotFoundError).
- **Summary:** every seed / dry-run ends with a placeholder count, currently
  `PLACEHOLDER CONTENT: 13/13 module(s) still on shared placeholder banks: …`.
  The shared samples are slated for deletion once all weeks have real content.
- **No duplication:** the placeholder content was NOT copied 13×; the
  fallback+warn keeps all quizzes seeding with zero copies. One example dir
  `data/banks/quiz-02/` holds only a README describing the convention — a
  README alone does not count as a bank (only round files do).
- **Code:** `seed_questions.py` — new `resolve_sources()` (resolution +
  existence checks + warnings) and `placeholder_summary()`;
  `load_and_validate()` now returns `(cfg, questions, placeholder_rounds)`;
  `DEFAULT_SOURCES` renamed `SHARED_PLACEHOLDER_BANKS`.
- **Tests:** `test_seed_questions.py` — resolution order (per-week wins >
  shared fallback + warn > explicit wins over both), README-not-a-bank,
  missing-explicit-path hard error, summary counts, per-week bank parsed
  end-to-end, and a full `main(--dry-run --all)` run asserting warnings +
  the `1/2` summary. All pure/no-DB.
- **Docs:** `data/_module-template.json` `_comment_sources`,
  `scripts/README.md` banks note, `docs/EXTENDING.md` §1 (new authoring step),
  `docs/OVERVIEW.md` quiz-content routing row, `data/banks/quiz-02/README.md`.

## Verification

`cd scripts && uv run pytest` (43 passed) + `uv run ruff check .` (clean) +
`env -u DATABASE_URL uv run seed_questions.py --dry-run --all` — all 13
quizzes validate, 26 placeholder warnings + the 13/13 summary appear. No DB
touched; nothing committed.
