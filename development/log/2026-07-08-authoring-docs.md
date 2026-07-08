# 2026-07-08 — Question-authoring docs (bank format spec)

## Why

Mass-authoring of real per-week quiz questions is about to start. The MCQ
format was documented (EXTENDING §1) but the short-answer bank markdown format
(`data/banks/<slug>/round{1,2}.md`) existed only implicitly in
`scripts/parsers.py` and the two big placeholder sample files — no spec an
author could follow, easy to make silent mistakes (misspelled markers seed
empty rubrics; wrong headings drop questions entirely).

## What changed (docs + one test fixture; no behavior changes)

- **`data/banks/README.md` (new)** — the canonical authoring spec: round1 vs
  round2 heading structure and exact section markers; how source id /
  prompt / ideal answer / folded rubric / difficulty / topic / topic_group are
  derived; what "Likely bad answers" and "Grading notes" do (folded into the
  LLM grading rubric) and that follow-up probes are trimmed (`Follow-ups:`
  marker in R1, quoted bullets in R2); the R2 inputs-extraction rules (named
  tables → `pd.DataFrame`, fences, inline literals); that topic_group
  `python-coding` renders a code editor; one minimal complete example per
  round; "the 6 mistakes the parser won't forgive"; workflow footer (file
  locations, `--dry-run`, placeholder warnings, same-source rule, automatic
  eval_cache purge).
- **`scripts/test_parsers.py`** — the doc's two example questions added
  verbatim as fixtures (`DOC_R1_EXAMPLE` / `DOC_R2_EXAMPLE`) with two tests
  asserting every documented derived field (source, difficulty, topic_group,
  prompt/ideal, rubric folding + probe trimming, R2 inputs snippet), so the
  spec's examples can never silently rot. `uv run pytest` 45 passed; `ruff
  check .` clean.
- **`docs/EXTENDING.md` §1** — new "Quick path — add ONE question to an
  existing week" (edit bank/mcqs file → dry-run → seed `--module`), linking
  the new spec; step 3's format pointer now goes to `data/banks/README.md`.
- **`data/banks/quiz-02/README.md`** — points at the spec instead of being the
  (format-less) reference itself; dropped the stale "format still being
  designed in the quiz-design repo" line.
- **`docs/OVERVIEW.md`** — quiz-content routing row's Doc column now also
  names `data/banks/README.md` as the bank-format doc.

Not committed (per instruction).
