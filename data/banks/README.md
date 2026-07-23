> **LEGACY (converter input only).** This bank format is no longer seeded directly.
> The parts-model pipeline (`docs/QUIZ_BANK_SPEC.md` + `data/quiz-NN.json`) replaced it;
> these files feed `scripts/convert_legacy_bank.py` and are deleted at real-bank cutover.

# Question banks — start here

This directory holds the per-week **short-answer** banks: one directory per
quiz, `data/banks/<slug>/round1.md` (conversational short-answer) and
`round2.md` (whiteboard coding), where slug = `quiz-NN` matches the blueprint
file `data/quiz-NN.json`. MCQ banks are NOT in here — they live at
`data/mcqs-<slug>.json` (format: `docs/EXTENDING.md` §1).

**A week needs only the banks its blueprint draws from.** Question-type mixes
are per week and still in flux while the 13 quizzes are being designed: an
MCQ-only week needs no `data/banks/<slug>/` directory at all, a
short-answer-only week needs no `mcqs-<slug>.json`, and a week whose blueprint
has no `python-coding` slot needs no `round2.md`. `scripts/seed_questions.py`
works out what each blueprint requires; a NEEDED round file that doesn't exist
yet falls back to the shared placeholder banks (`general/`,
`whiteboard-coding/`) with a loud warning until real content lands.

**To add or change questions:** edit the week's round file (format below) or
its MCQ json, validate with
`cd scripts && uv run seed_questions.py --dry-run --module quiz-NN` (no DB),
then seed for real. The full recipe — blueprints, new weeks, new question
types, the same-source revision rule — is `docs/EXTENDING.md` §1.

The rest of this file is the canonical **authoring spec** for the
round1/round2 markdown formats, parsed by `scripts/parsers.py` and seeded into
the `questions` table by `scripts/seed_questions.py`. The two minimal examples
below are kept **verbatim** as fixtures in `scripts/test_parsers.py`, so if
the parser ever changes, this doc fails a test instead of silently rotting.

## The two formats at a glance

| | Round 1 (`round1.md`) | Round 2 (`round2.md`) |
|---|---|---|
| What it is | Conversational short-answer ("talk me through it") | Whiteboard **coding** problem (student writes Python) |
| Question heading | `## Q<n>. Title` | `## Problem <n> — Title` |
| Sections inside | Bold inline markers (`**Question.**` …) | `###` sub-headings (`### Problem` …) |
| `source` id | `R1-Q<n>` | `R2-Q<n>` |
| `type` | `short_answer` | `short_answer` |
| `topic_group` | Derived from the **Topic** prefix (see below) | Always `python-coding` |
| Student answer UI | Plain text box | **Code editor** + copyable inputs cell |
| Sample data | n/a | Extracted from `### Problem` into a runnable `inputs` snippet |

Anything before the first question heading (file title, coverage map, notes to
yourself) is ignored by the parser — write whatever preamble you like.
Separate questions with `---` if you want; the heading is what splits them.

`topic_group` is not cosmetic: `python-coding` on a short-answer question makes
the app render a **code editor** with a copyable-inputs cell instead of a text
box (`web/src/lib/quiz/questionTypes.ts`). Round 2 questions get it
automatically; never hand a discussion question a `python-coding` group, and
never author a coding problem in round1 format. The `(type, topic_group,
difficulty)` triple is also the stratum the blueprint in `data/quiz-NN.json`
draws from — a question only enters the quiz if some blueprint slot matches
its stratum exactly.

## Round 1 format

Each question is one block:

```text
## Q<n>. <title>                                  ← level-2, "Q", number, dot
**Question.** …                                   ← becomes prompt (required)
**Ideal answer.** …                               ← becomes ideal_answer (required)
**Examples of likely bad answers.** …             ← folded into rubric (optional)
**Rubric.** …                                     ← folded into rubric (required)
**Grading notes / what matters.** …               ← folded into rubric, probes trimmed (optional)
**Difficulty:** <label> · **Topic:** <topic>      ← footer (required, must be LAST)
```

The bold markers are matched as **exact strings** (dot and all) and each
section runs until the next marker, so keep them in this order and put the
`**Difficulty:** … · **Topic:** …` footer last — the Topic is read from the
text after the Difficulty marker.

Field derivation:

- `source` = `R1-Q<n>` from the heading number. The title is display-only.
- `difficulty`: the label after `**Difficulty:**`, case-insensitive, exactly
  one of `easy`=1, `medium`=2, `medium-hard`=3, `hard`=4.
- `topic`: everything after `**Topic:**` to end of line (free text, shown to
  instructors only).
- `topic_group`: from the topic's **prefix** (case-insensitive) — it must
  start with one of:

  | Topic starts with… | topic_group |
  |---|---|
  | `Python core` | `python-core` |
  | `Agentic` | `agentic` |
  | `Data eng` | `data-eng` |
  | `Cross-cutting` | `cross-cutting` |

  Any other prefix is a hard parse error. Convention:
  `**Topic:** Python core — grain/keys/joins`.

### Minimal round-1 example (complete, parseable)

````markdown
## Q7. The join that doubled revenue

**Question.** Revenue doubled after you joined `customers` to `orders`. What happened,
and what do you check first?

**Ideal answer.** The join fanned out on duplicate keys; check the row grain on both
sides and reconcile the total to the trusted ledger.

**Examples of likely bad answers.**
- "Drop duplicates at the end" — masks the fan-out without diagnosing it.

**Rubric.**
- **Strong:** names the fan-out AND reconciles to a trusted total.
- **Weak:** picks a fix without diagnosing the grain.

**Grading notes / what matters.** Listen for grain discipline, not join-type recall.
Follow-ups: (1) "How would you assert key uniqueness in code?"

**Difficulty:** medium · **Topic:** Python core — grain/keys/joins
````

This parses to: `source="R1-Q7"`, `type="short_answer"`, `difficulty=2`,
`topic_group="python-core"`; the rubric folds in the bad answers and the
grading notes **minus** the `Follow-ups:` run (see "How the rubric is graded"
below).

## Round 2 format

Each problem is one block:

```text
## Problem <n> — <title>                          ← level-2; em dash (—) or hyphen after the number
**Difficulty:** <label> · **Topic:** <topic> · **Industry:** <industry>
### Problem                                       ← becomes prompt (required)
   …statement, **Input — `name`:** data, **Expected output** table…
### Ideal answer                                  ← becomes ideal_answer (required)
### Likely bad answers                            ← folded into rubric (optional)
### Rubric                                        ← folded into rubric (required)
### Grading notes & probes                        ← folded into rubric, probes trimmed (optional)
```

- `source` = `R2-Q<n>`; `topic_group` is always `python-coding` (code editor).
- `difficulty`: same four labels as round 1, on the metadata line.
- `topic`: the text between `**Topic:**` and ` · **Industry` — the
  `· **Industry:** …` tail is **required** or the topic comes out empty.
- The **entire** `### Problem` section is the student-facing prompt, including
  the sample input and expected output — write those for students, not for
  yourself. The ideal answer / rubric never reach the student.

### Inputs extraction (the copyable code cell)

The app shows coding students a copy-paste cell of **runnable Python defining
every input**, auto-built from the `### Problem` section (everything before
`**Expected output`). For it to work:

- There must be a bold input marker: `**Input — `name`:**` or
  `**Sample input — `name`:**` (anything starting `**Input` / `**Sample input`).
  No marker → no inputs cell.
- Every piece of data needs a **name**: the nearest preceding bold line that
  backtick-quotes an identifier names it. Three data shapes are recognized, in
  document order:
  - a **markdown table** → `name = pd.DataFrame({...})` with per-column type
    inference (int / float / everything-else-as-string; backticks and quotes
    around cell values are stripped). An unnamed table is silently dropped.
  - a **fenced code block** (```python or untagged) → kept verbatim if it
    already assigns variables, otherwise `name = <code>`.
  - an **inline literal** on a bold line, e.g. ``**Input — `raw`:** `["CA", "ca."]` ``
    → `name = ["CA", "ca."]`.
- `import pandas as pd` is prepended automatically when a table is converted.
- After seeding, sanity-check the generated snippet (dry-run prints nothing per
  question; easiest is to paste the problem into the fixture pattern in
  `scripts/test_parsers.py` or check the rendered quiz). Dates in tables come
  out as **strings** — write problems so students do the `to_datetime` step.

### Minimal round-2 example (complete, parseable)

````markdown
## Problem 3 — Latest status per ticket

**Difficulty:** medium-hard · **Topic:** dedup-by-latest · **Industry:** SaaS

### Problem
An append-only log stores ticket status changes. Return each ticket's **latest** status,
sorted by `ticket_id`.

**Input — `events`:**

| ticket_id | status | ts |
|---|---|---|
| T1 | open | 2025-05-01 |
| T1 | closed | 2025-05-02 |
| T2 | open | 2025-05-03 |

**Expected output:**

| ticket_id | status | ts |
|---|---|---|
| T1 | closed | 2025-05-02 |
| T2 | open | 2025-05-03 |

### Ideal answer
```python
result = (events.sort_values("ts")
                .groupby("ticket_id").tail(1)
                .sort_values("ticket_id").reset_index(drop=True))
```
Complexity O(n log n) from the sort.

### Likely bad answers
- Grouping by `status` instead of taking the latest `ts` per ticket.

### Rubric
- **Technical:** correct sort + dedup-by-latest, per ticket.
- **Complexity:** names O(n log n); no per-ticket rescans.

### Grading notes & probes
- "What happens when two rows tie on `ts`?"
- Accept plain-Python dict solutions as fully equivalent.
````

This parses to: `source="R2-Q3"`, `difficulty=3`, `topic="dedup-by-latest"`,
`topic_group="python-coding"`; `inputs` becomes
`import pandas as pd` + `events = pd.DataFrame({...})`; the prompt carries the
statement plus both tables; the rubric keeps the "Accept plain-Python…"
guidance bullet but drops the quoted probe question.

## How the rubric is graded (what folding means)

The LLM grader never sees your markdown file — it sees one folded `rubric`
string per question, built as:

```
<**Rubric.** / ### Rubric section>
#### Likely bad answers
<that section, verbatim>
#### Grading notes
<that section, with interviewer-only probes REMOVED>
```

"Likely bad answers" therefore directly teaches the grader what to penalize —
write them as real misconceptions, not strawmen. "Grading notes" is for
guidance that helps grade the answer **on the page**. Follow-up questions an
interviewer would ask next are useless for grading and are trimmed out:

- Round 1: everything from a literal `Follow-ups:` (or `Follow-up:`) marker to
  the end of the notes is cut — keep your probes behind that marker.
- Round 2: any notes **bullet that starts with a quoted question** —
  `- "…"` or `- *(tag)* "…"` — is dropped (with its wrapped continuation
  lines). Unquoted bullets are grading guidance and stay.
- If nothing grading-relevant survives, the Grading notes block is omitted
  entirely (that's fine).

## The 6 mistakes the parser won't forgive

1. **Wrong heading shape** — `### Q7.`, `## Q7 ` (no dot), `## Problem 3: title`
   (colon instead of dash). The question is silently **not parsed at all**;
   you find out when the blueprint stratum check fails, or worse, don't.
2. **Misspelled section markers** — `**Ideal Answer.**` (capital A),
   `**Rubric**` (missing dot), `### Grading notes` (round 2 needs the full
   `### Grading notes & probes`). Exact-string match: the section is silently
   missing, and the question seeds with an **empty** ideal answer or rubric.
3. **Bad difficulty label** — anything other than `easy` / `medium` /
   `medium-hard` / `hard` (e.g. `moderate`), or a missing `**Difficulty:**`
   line: hard crash (`ValueError`) on parse.
4. **Round-1 topic with an unmapped prefix** — the Topic must start with
   `Python core` / `Agentic` / `Data eng` / `Cross-cutting` or parsing crashes
   with "could not map R1 topic to a group".
5. **Duplicate question numbers** — two `## Q7.` blocks collide on
   `source=R1-Q7`; the seeder exits with "duplicate source id(s)". Renumbering
   an *existing* question is just as bad (see the same-source rule below).
6. **Round-2 metadata-line drift** — omitting the ` · **Industry:** …` tail
   silently blanks the topic; an input table with no preceding
   `` **Input — `name`:** `` marker is silently dropped from the copyable
   inputs cell; a missing `**Expected output**` marker makes the input scan
   run past where it should.

Every crash in 3–4 aborts the whole seed before any DB write; the silent ones
(1, 2, 6) are why the dry-run + a read-through of what parsed is not optional.

## Workflow

1. Files go in `data/banks/<slug>/` as `round1.md` and/or `round2.md` (slug =
   `quiz-NN`, matching `data/quiz-NN.json`) — only the rounds the week's
   blueprint draws from are required (`round2` supplies the `python-coding`
   slots; `round1` supplies every other short-answer group). A README in the
   directory does NOT count as a bank. While a NEEDED round file is missing,
   seeding falls back to the shared **placeholder** bank for that round
   (`general/general-sample.md`, `whiteboard-coding/whiteboard-coding-sample.md`)
   and prints a loud per-quiz warning plus an end-of-run placeholder count —
   those two samples are also the reference corpus for the formats above.
   Unneeded rounds are simply skipped, no warning.
2. Validate without touching the DB:
   `cd scripts && uv run seed_questions.py --dry-run --module quiz-NN`
   (checks parsing, duplicate sources, difficulty range, and that every
   blueprint slot's stratum has a question; warns when a stratum has only 1).
3. Seed for real: `uv run seed_questions.py --module quiz-NN`.
4. **Revising**: edit the question in place and keep its number — the upsert
   key is `(module_id, source)`, so `R1-Q7` must stay `R1-Q7`
   (docs/EXTENDING.md §1, "the same-source rule"). Never delete/renumber a
   seeded question: pruning cascades away student history.
5. **Auto-invalidation**: when a re-seed changes a question's prompt, ideal
   answer, folded rubric, or inputs, the seeder deletes that question's
   `eval_cache` rows in the same transaction — no student gets an LLM grade
   cached against the pre-revision question. No manual step; expect the log
   line "revised … deleted N stale eval_cache row(s)". Rubric-affecting edits
   are cheap pre-term and progressively more cache-expensive mid-term.
