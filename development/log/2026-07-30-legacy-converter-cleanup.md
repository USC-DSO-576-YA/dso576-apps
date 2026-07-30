# 2026-07-30 — Legacy quiz-converter artifacts removed

Peng's call: he is recreating every module 2–13 bank himself under the new
slot-group format (QUIZ_BANK_SPEC), so the 2025-era converter inputs go now —
no legacy code confusing future agents.

## Deleted

- `data/banks/` (README + `general/general-sample.md` +
  `whiteboard-coding/whiteboard-coding-sample.md`) — legacy round1/round2
  markdown interview banks, converter input only.
- `data/mcqs-quiz-01.json` … `data/mcqs-quiz-13.json` — legacy MCQ banks,
  converter input only.
- `scripts/convert_legacy_bank.py` + `scripts/test_convert_legacy_bank.py` —
  the one-off that produced today's synthetic `MCQ`/`R1`/`R2` routes in
  `data/quiz-NN.json`.
- `scripts/parsers.py` + `scripts/test_parsers.py` — round1/round2 markdown
  parser; its only consumer was the converter.

Kept (deliberately): `data/quiz-NN.json` (live seeds), `data/quiz.schema.json`,
`data/_module-template.json` (now flagged LEGACY in its `_README`; deleted at
content cutover per OPERATIONS §20), `enrich_mcq_explanations.py` (DB-facing,
not a converter input; already flagged legacy, deleted at cutover), and the
`legacy_choice_explanations_snapshot` table (drop is a migration, at cutover).

## References updated

- `README.md` — `data/` table row no longer mentions `mcqs-*.json`.
- `scripts/README.md` — converter + parsers rows removed; DB-warning note and
  the parts-model Notes bullet rewritten (banks authored per QUIZ_BANK_SPEC,
  cut over via `--replace-bank`, no converter step).
- `docs/OPERATIONS.md` §20 — "Legacy converter cutover" bullet rewritten as
  "Legacy-content cutover": per-module `--replace-bank`, converter + inputs
  recorded as deleted 2026-07-30; remaining leftovers listed.
- `docs/QUIZ_BANK_GENERATION.md` — cutover reminder now describes the
  `--replace-bank` retirement instead of a DB route purge.
- `docs/DATA_MODEL.md` — snapshot-table row notes its reader is gone.
- `data/_module-template.json` — `_comment_sources` block (banks/mcqs
  machinery) removed; `_README` marks the file legacy.
- `scripts/seed_questions.py` docstring + `test_seed_questions.py` discovery
  fixture no longer reference the mcqs banks.

Historical logs and codebase reviews under `development/` untouched (history,
not reference).

## Verification

- `cd web && npx tsc --noEmit` clean; `npx vitest run` 93 files,
  931 passed / 1 skipped.
- `cd scripts && uv run pytest -q` 213 passed; `uv run ruff check .` clean.
- `uv run python seed_questions.py --dry-run --all` validates all 13
  `data/quiz-NN.json` — the live seeds have no dependency on the deleted
  inputs.

Not committed — Peng reviews the working tree.
