# 2026-07-08 — Blueprint flexibility: need-driven banks, per-week type mixes

## Why

The quiz design draft (`course_contents/syllabus/quiz_and_session_design_draft.md`,
v4, in pencil) fixes each quiz as an ordered **spine** of positions, each
position a **bucket** of interchangeable questions — and the per-week type
mixes are still in flux (a week may end up MCQ-only, short-answer-only, or a
new format entirely). The seeding pipeline hard-assumed every module has both
an MCQ bank and both round banks: a zero-MCQ week without `mcqs-<slug>.json`
died with "not found" unless the author knew to write `"mcqs": null`, and a
zero-short-answer week pulled placeholder banks + emitted placeholder warnings
for rounds its blueprint never draws from.

## What changed

- `scripts/seed_questions.py` — source resolution is now **need-driven by the
  blueprint**: new `source_for_slot()` / `needed_sources()` map slots to
  sources (mcq slots → `mcqs`; short-answer `python-coding` → `round2`; other
  short-answer groups → `round1`). `resolve_sources()` only *requires* the
  needed sources: an unneeded missing default is silently `None` (no
  placeholder, no warning, no error); a needed missing round still falls back
  to the shared placeholder with the loud warning; a needed missing mcqs
  default is now a clear hard error naming the slot count. An unneeded default
  file that EXISTS is still seeded (extra pool = optional practice). Explicit
  `sources` entries still beat everything; `null` still forces a source off.
- `scripts/test_seed_questions.py` — new pure/no-DB coverage: MCQ-only module
  with zero round banks (clean, no warnings), SA-only module with no mcqs file
  (clean), mcq-slots-without-bank hard error, placeholder warning fires only
  for needed rounds, unneeded-but-present bank still seeds, mixed module from
  pure defaults (no `sources` key), `needed_sources` mapping incl. unknown
  future types (ignored here; `validate_blueprint` catches them). 52 pass.
- `data/banks/quiz-02/` (README-only example dir) **removed**; its message
  folded into `data/banks/README.md`, which is now the single canonical entry
  point (per-week convention + need-driven contract up top, then the
  round1/round2 authoring spec unchanged).
- Docs: `docs/EXTENDING.md` §1 gains the flexibility-contract paragraph
  (per-week mixes are free; a week needs only the banks its blueprint draws
  from; new types follow the registry fanout) and need-conditional steps 2–3;
  `docs/OVERVIEW.md` routing row, `scripts/README.md` note, and
  `data/_module-template.json` `_comment_sources` updated to match.

## Expressiveness map (draft concept → existing mechanism)

- position / spine order → blueprint slot (`{slot, type, topic_group,
  difficulty}`), presented in slot order (`selection.ts` sorts by slot).
- bucket of interchangeable samples → the stratum pool: all bank questions
  matching a slot's `(type, topic_group, difficulty)`; the app draws one per
  slot, no repeats within an attempt.
- difficulty ramp L1→L3 → `difficulty` 1..4.
- per-unit uniform shape / buckets sliding between weeks → authoring
  convention across `data/quiz-NN.json` files (buckets move by moving bank
  questions + slots between weeks; same-source rule preserves history).
- strand rotation inside a bucket (e.g. right/right vs right/wrong specimens)
  → multiple questions in one stratum.
- rubric-floored open-ended items → `rubric`/`ideal_answer` text (LLM-graded).

## Extension points — deliberately NOT built

- **`bucket` narrowing tag**: two short-answer positions in one quiz that
  share `(type, topic_group, difficulty)` currently merge into one pool (e.g.
  a draft Q4 with two distinct read-L4 buckets at the same difficulty). MCQs
  dodge this (free-form `topic_group`); round-1 groups are a fixed 4-prefix
  map. If mass-production hits this, add an optional `bucket` tag on bank
  questions + slots as a narrowing filter — but it touches the `questions`
  schema, `selection.ts`, and the parsers, so it waits for a real need.
  Interim: differentiate by difficulty, or MCQ topic_group.
- **Per-slot weights** ("a write position counts ~2 slots") — paper-quiz
  design fact; the practice app's `required_count = len(blueprint)` is fine.
- **Quiz timing (15/20 min)** — in-person paper concern; v2 dropped module
  timing on purpose.
- **New round formats / question types** — already routed: banks by
  `sources`/`MCQ_BANK_TYPES`, app behavior by the `questionTypes.ts` registry
  (EXTENDING.md §1 fanout).

## Verification

`cd scripts && uv run pytest` (52 passed), `uv run ruff check .` clean,
`env -u DATABASE_URL uv run seed_questions.py --dry-run --all` green against
the real 13 quizzes (behavior unchanged for them — all have MCQ banks and
mixed blueprints; both rounds still warn placeholder until real per-week
content lands). No DB touched; nothing committed.
