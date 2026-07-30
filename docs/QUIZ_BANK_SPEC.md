# DSO-576 Quiz Bank Spec — the authoring contract for per-module quiz files

This document is the complete, self-contained contract for producing a
per-module quiz file for the DSO-576 practice-quiz app. You are writing for a
seeder you will never run and an app you will never see; this document plus
the JSON Schema at **`data/quiz.schema.json`** (the machine contract — that
file is authoritative wherever prose and schema could disagree) is everything
you get. If you follow this spec exactly, your file seeds cleanly on the first
try. If you improvise — extra fields, a seventh part kind, keys in creative
places — the seeder rejects the file.

(If your task is *generating new questions* from a module's finalized
samples — not just formatting given content — your task brief comes from
`docs/QUIZ_BANK_GENERATION.md`; this spec remains the format contract it
defers to.)

Requirement words: **MUST** / **MUST NOT** are hard validation failures.
**SHOULD** produces warnings or bad student experience. "The seeder" is the
validation + ingest pipeline; "the grader" is the AI that evaluates open
parts; "reveal" is what students see after committing an answer.

---

## 1. What you are producing

**One JSON file per module quiz, named `quiz-NN.json`** (e.g. `quiz-04.json`),
containing an envelope and a list of questions:

```json
{
  "slug": "quiz-04",
  "quiz_number": 4,
  "label": "Quiz 4 — Unpack an Agent-Written Pipeline",
  "description": "One-paragraph student-facing scope description.",
  "draws": [
    { "route": "A", "count": 2 },
    { "route": "C", "count": 1 },
    { "route": "G", "count": 0 }
  ],
  "route_labels": {
    "A": "Filter → groupby → exact Series",
    "C": "Vanished group vs zero",
    "G": "Reverse trace"
  },
  "questions": [ { "…": "see section 2" } ]
}
```

- `slug` MUST match the pattern `quiz-NN` and agree with `quiz_number`.
- `draws` sizes **one sample quiz**: the sum of counts is the per-sample
  size, and the per-route counts feed the seeder's satisfiability checks
  (section 8). They do NOT shape runtime composition — the app's
  route-rotation dealer serves every labeled route into sample quizzes (and
  therefore homework). There is no practice-only route: `"count": 0` is
  legal but only declares the route, it does not exempt it (section 8).
- `route_labels` MUST provide a human label for every route that appears on
  any question or draw.

**How your file is consumed.** A seeder validates it (schema first, then the
semantic checks in section 10), then splits every part into two stored
structures: a student-safe **config** (what a student sees before answering)
and a reveal-only **answer key** (correct values, explanations, model
answers). You author them **together, inline** — each part carries its own
`key` and optional `explanation` right next to its config, because that is
the natural way to write a question — and the seeder does the splitting.

**Why keys are reveal-only.** Students see part configs *before* committing
an answer; keys, explanations, and rubrics reach the client only *after*
commit (rubrics never). The app enforces this structurally — server guards
walk every pre-commit payload and hard-fail on any answer-key material. Two
consequences for you:

1. Answer material MUST live only in `key` / `explanation` / `rubric` /
   question-level `explanation` fields — never inside prompts, option texts,
   given table cells, templates, or starters. A leaked answer in a config
   field is served to students before they answer, and no validator can
   catch prose leaks. This is your responsibility.
2. Your part/blank/option ids MUST NOT collide with the reserved names the
   guards scan for (section 10, check 14).

## 2. The question object

```json
{
  "source": "04-Q10",
  "route": "C",
  "title": "Two absent groups, two different mechanisms",
  "prompt": "Markdown stem …",
  "parts": [ { "…": "section 3" } ],
  "rubric": null,
  "explanation": "Optional closing walkthrough (reveal-only)."
}
```

All of `source`, `route`, `title`, `prompt`, `parts`, `rubric` are REQUIRED
(`rubric` may be `null`); `explanation` is optional.

**`source`** — the bank id, format `NN-QNN` (`04-Q10`), where `NN` MUST equal
the file's `quiz_number`. This is the question's permanent identity:

- **Same-source revision rule.** To fix or improve a question, re-issue it
  under the **same** `source`; the seeder updates the stored question in
  place (and re-grades affected auto parts). Never renumber a revised
  question and never reuse a retired number for new content — student
  history hangs off the source id.
- If one bank item yields two separately-drawn questions, give each its own
  source id; never emit the same source twice in one file.
- Ids like `MCQ-*`, `R1-*`, `R2-*` are reserved for machine-converted legacy
  content. You MUST NOT author them.

**`route`** — the bank's Route/Group letter for this question (`"A"`,
`"B"`, …). It is the rotation stratum: the app shuffles within each route
and rotates across routes when dealing sample quizzes, labeling each
question with `route_labels[route]`.

**`title`** — a short, student-facing heading. It MUST be **spoiler-free**:
it is visible before (and while) the student answers.

- Good: `"Ordered conditions and fall-through"`, `"Match calls to returns"`,
  `"Recover the missing filter operator"`.
- Bad (leaks the verdict or the answer): `"Wrong boundary operator"`,
  `"Guard order that is correct"`, `"Does the number answer the question?
  (No)"`, `"The group that vanished"`. Bank catalogs use such labels
  internally — **strip them and re-title** when converting. The seeder warns
  on a heuristic word list ("(No)", "(Yes)", "Flawed", "Wrong boundary",
  "vanished", …) but cannot catch every spoiler; read your title as a
  student would.

**`prompt`** — the shared stem, in GitHub-flavored markdown (fenced code
blocks and markdown tables both render). Contract:

- Everything the question needs MUST be in the prompt or part prompts:
  data tables, code specimens, policies, observed outputs. Questions are
  self-contained; students have no other materials.
- **Given-data tables are markdown tables in the prompt** (read-only);
  tables the student *fills in* are `table` **parts** (section 3), never
  markdown.
- **API glosses** ("Given: `.nlargest(2, 'fee')` keeps the 2 rows with the
  largest `fee`") go in the prompt, *always before* any options or parts
  that depend on them — a student must never meet the construct in an
  option before meeting its gloss.
- Per-part instructions ("(a) …", "(b) …") go in **part** `prompt` fields,
  not the question prompt (section 5, subpart lettering).

**`rubric`** — instructions to the AI grader, REQUIRED (non-null) iff the
question has any `text` or `code` part, and MUST be `null` otherwise. The
grader receives: the question prompt, every part prompt, every model answer,
the rubric, **and the student's answers to ALL parts — including auto-graded
parts, with their correctness**. Write rubrics that use that: "grade (b)
against the verdict chosen in (a)". Students never see the rubric, in any
state. See section 9.

**`explanation`** (question level, optional) — a closing walkthrough rendered
at the end of the reveal, after all per-part reveals.

## 3. The six part kinds

Every question is an ordered list of **parts**; each part is one interaction
with its own answer and its own slice of the key. The `kind` values are
exactly:

```
"blanks", "choice", "code", "multi_select", "table", "text"
```

There is no seventh kind and no per-kind extra fields — the schema rejects
unknown properties everywhere. All parts share: `id` (unique within the
question; letter first, then letters/digits/underscore; NOT a reserved name —
check 14), optional `prompt` (markdown, shown above the input), `key`
(required), optional `explanation` (reveal-only, per-part walkthrough).

`choice`, `multi_select`, `table`, and `blanks` are **auto-graded at commit**
(instant per-cell marks). `text` and `code` are **AI-graded asynchronously**.
A question mixing both is normal — most bank items are an auto part plus an
open justification.

### 3.1 `choice` — pick one option

```json
{
  "id": "a", "kind": "choice", "prompt": "(a) Which answer is exact?",
  "options": [ { "id": "opt_a", "text": "…" }, { "id": "opt_b", "text": "…" } ],
  "key": {
    "correct": "opt_b",
    "explanations": { "opt_a": "why wrong …", "opt_b": "why right …" }
  }
}
```

- ≥ 2 options; option ids unique in the part; `key.correct` MUST be one of
  them.
- **`explanations` is REQUIRED with FULL coverage — one entry per option,
  every option, including the correct one.** The reveal shows the student
  why their pick was wrong *and* why the right one is right; a missing entry
  is a seed-time hard failure (check 4). Write each distractor's entry as
  the specific mistake that produces it, not "Not the answer."
- Commit gate: an option is selected. Grading: exact id match.

### 3.2 `multi_select` — pick exactly N / all that apply

```json
{
  "id": "a", "kind": "multi_select", "prompt": "Select the **exactly two** inputs …",
  "options": [ { "id": "i5", "text": "5" }, { "id": "i10", "text": "10" } ],
  "select_count": 2,
  "key": { "correct": ["i11", "i29"], "explanations": { "…": "full coverage" } }
}
```

- `select_count` is REQUIRED: an integer for "choose exactly N" (MUST equal
  `len(key.correct)` — check 4), or `null` for "select all that apply".
- `key.correct` is a non-empty set of option ids. Grading is **set
  equality** — missing picks and extra picks both make the part wrong.
- Commit gate (soft): at least one option selected; a student may commit
  with fewer than `select_count` picks and simply grades wrong.
- `explanations`: REQUIRED, full coverage, same rule as `choice`.

### 3.3 `table` — grid with given and blank cells, optional pool

```json
{
  "id": "a", "kind": "table",
  "columns": [ { "header": "Name" }, { "header": "Exact value", "align": "right" } ],
  "rows": [
    [ { "text": "`a`" }, { "blank": "a_val" } ],
    [ { "text": "`b`" }, { "blank": "b_val" } ]
  ],
  "pool": ["optional", "choice", "pool"],
  "key": { "blanks": { "a_val": "10", "b_val": "14" } }
}
```

- Every row MUST have exactly `columns.length` cells (check 3). A cell is
  either **given** — `{ "text": "…" }`, rendered read-only (may be `""`) —
  or **blank** — `{ "blank": "cell_id" }`, a student input.
- Blank ids are unique within the part; `key.blanks` MUST key every blank
  and nothing else (check 2). Each value is an **Accept** (section 4).
- **THE HARD RULE — given cells must never restate a blank's answer.** If a
  given cell anywhere in the part (a worked example row, a repeated total, a
  printed hint) contains the exact value some blank expects, the student can
  copy it and the part measures nothing. No validator can detect this —
  values legitimately recur — so it is on you: after authoring a table, scan
  every `text` cell against every accept in the key. A deliberately worked
  *first* row is fine only when its cells answer no other row's blank.
- **`pool`** (optional) turns EVERY blank cell in the part into a dropdown
  over the pool entries — used for matching ("two values are unused") and
  adjudication (`approve` / `reject` / `revise`). Rules:
  - With a pool, each blank's accept MUST be a **single string exactly equal
    to one pool entry** — no alternates, no `ci`/`strip_quotes` objects
    (check 5). Alternates would make the unused-pool reveal uncomputable.
  - **Unused-pool reveal derivation:** the reveal computes
    `unused = pool − {assigned keys}` and shows "Unused: 6, 18"
    automatically. You do not author it; you get it right by making pool
    entries and keys match *character for character*.
  - Pool entries may be reused across blanks (Yes/No grids, adjudication).
    The seeder warns when pool size equals the blank count (no
    distractors) — a matching pool SHOULD carry unused values so
    elimination alone cannot finish it.
  - The pool applies to the **whole part**. A table needing one dropdown
    column and one free-typed column MUST be split into two parts (or drop
    the pool and let both columns be typed).
- Commit gate (soft): at least one cell filled. Empty cells grade incorrect
  (the UI warns "N cells empty" before commit). Grading is per-cell; the
  part is correct only if all cells are correct; the reveal marks each cell.

### 3.4 `blanks` — inline blanks in a code or prose template

```json
{
  "id": "a", "kind": "blanks",
  "template": "{{l1}}\n{{l2}}",
  "language": "text",
  "key": { "blanks": { "l1": "L 2", "l2": "R 5" } }
}
```

- `template` holds `{{blankId}}` placeholders — double braces, **no spaces
  inside** (`{{ b1 }}` and `{b1}` are the classic authoring errors; the
  seeder lints for both, check 2). Every placeholder MUST have a key entry
  and vice versa.
- `language` present ⇒ the template renders as a fenced code block of that
  language with input boxes at the placeholders — `"python"` for code,
  **`"text"` for transcribing ordered program output** (the canonical
  encoding for "write the printed lines", section 5). Omit `language` for
  inline prose blanks ("`answer` = {{val}} · type {{typ}}").
- Be aware the template's shape leaks structure (a four-line output template
  reveals there are four lines). Acceptable when the prompt already states
  the count; when the *count itself* is the tested skill, re-author the item
  (ask for the count in a separate blank first, or make the part a `text`
  part).
- Same key/gate/grading rules as `table` cells.

### 3.5 `text` — free prose, AI-graded

```json
{
  "id": "b", "kind": "text", "prompt": "(b) In one line: …",
  "min_chars": 10,
  "key": { "model_answer": "The reference answer the grader and reveal use." }
}
```

- `min_chars` (default **40**) is a **hard** commit gate — unlike cells, a
  too-short open answer cannot commit. Author LOW values (1–10) for
  one-line justification parts; see section 9.
- The reveal shows `model_answer` plus the AI feedback. The textarea blocks
  paste (course policy).

### 3.6 `code` — Python editor, AI-graded

```json
{
  "id": "a", "kind": "code", "prompt": "(a) Write `triage(pain, repeat_30d)` …",
  "starter": "def triage(pain, repeat_30d):\n    ...\n",
  "inputs": "print(triage(7, False))\n",
  "min_chars": 10,
  "key": { "model_answer": "def triage(pain, repeat_30d):\n    …" }
}
```

- `starter` (optional) pre-fills the editor; `inputs` (optional) is a shown
  block of sample calls / harness. **Both MUST parse under `ast.parse`**
  (check 9) and be self-contained with imports included — see section 9's
  starter/inputs contract.
- `min_chars` default 40; lower it when a correct answer is short (a
  two-line discriminating input).
- Same reveal/gate behavior as `text`.

## 4. Normalization & Accept semantics

Auto-graded cell answers (`table` and `blanks`) are compared to the key
after **exactly this normalization**, applied to both sides:

1. trim leading/trailing whitespace;
2. collapse every internal whitespace run to a single space;
3. strip one pair of surrounding backticks (`` `int` `` → `int`).

**Nothing else.** Comparison is **case-sensitive** and **quote-preserving**
by default. In a Python course this is load-bearing: `'abc'` ≠ `abc`,
`True` ≠ `true`, `6` ≠ `6.0`, `None` ≠ `none` — global case folding or
quote stripping would mis-grade the flagship value/type grids. Relaxations
exist only as **per-accept opt-ins**.

**The Accept forms** (the value of each `key.blanks` entry):

```text
"10"                                           ← single string
["4.5", "4.50"]                                ← list of alternates (OR)
{ "equals": ["filled"], "strip_quotes": true } ← alternates + opt-in flags
```

(Shown side by side for comparison — in your file each is a bare JSON value,
and JSON has no comments.)

- `ci: true` — case-insensitive comparison for this accept only.
- `strip_quotes: true` — surrounding `'…'`/`"…"` stripped for this accept
  only.
- Empty-string accepts are invalid everywhere (check 6).

**Consequence: quoting CAN encode types.** Because quotes survive
normalization, an accept of `"44"` (the two characters `4`,`4`) will reject
a student who types `"44"` *with* quotes to mean a string — and an accept of
`"\"44\""` will reject the student who omits them. Decide per blank:

- When the quoting **is the point** (the value column of a value/type grid
  where `"4"`-the-string vs `4`-the-int matters), keep strict quoting and
  let the **Type column carry the distinction preferentially** — accept the
  bare digits in the value cell and let `str` vs `int` in the type cell do
  the discriminating. Only demand quotes where the prompt explicitly says
  "exact value, quotes included".
- When quoting is **not the point** (a log label like `filled`, a returned
  word like `mid`), you MUST either list quoted and unquoted alternates —
  `["filled", "'filled'", "\"filled\""]` — or opt in `strip_quotes`:
  `{ "equals": ["filled"], "strip_quotes": true }`. Otherwise you will fail
  students for mirroring Python's own repr.

**The liberal-alternates checklist.** Strictness surfaces near-misses; the
author's duty is to enumerate every *correct* spelling (never wrong ones):

- **Decimals:** list trailing-zero variants — `["4.5", "4.50"]`. The seeder
  warns when an accept parses as a number and its trailing-zero variant is
  missing (check 6). `6` vs `6.0` MUST stay distinct (int vs float) — never
  list both unless both truly print.
- **Fractions:** where the exact value is a fraction, list the acceptable
  forms exhaustively — e.g. `["1/3"]` if only the fraction is exact, and do
  NOT accept `0.33`; if a decimal is also exact (`0.25`), list
  `["0.25", "1/4"]` deliberately.
- **Types:** backticks are already stripped by normalization, so `int`
  covers `` `int` `` — no backtick alternates needed, ever.
- **Python literals:** `True`, `False`, `None` exactly as Python spells
  them; do not add `ci` — casing is the skill.
- **The TypeError-cell convention:** when a table asks for a value that does
  not exist because the expression raises, the canonical answer is **`n/a`**
  with alternates **`—`** and **`error`**:
  `["n/a", "—", "error"]` (add `"TypeError"` as a further alternate when the
  prompt uses that word for the companion type cell). State the convention
  in the part prompt: "if the expression does not produce a value, write
  `n/a`".
- **Whitespace never matters** (collapsed) — do not author spacing
  alternates like `["combine 3 6", "combine  3  6"]`.

`choice`/`multi_select` grade on option **ids** exactly and no normalization
applies. Pool-table blanks bypass all of this: single exact pool string
(section 3.3).

## 5. Shape → parts recipes

The bank's ~21 authoring shapes (families **A–Q** in the module banks,
**R–U** from the pacing exemplars) all map onto the six kinds. Use this
table; do not invent new encodings.

| Family | Bank shape | Encoding |
|---|---|---|
| A | Multiple choice | one `choice` part |
| B | Value/type grids | `table` (Name / Exact value / Type), typed cells |
| C | Ordered printed output | **canonical transformation 3** below |
| D | Matching (calls → returns, "two unused") | `table` + `pool` with distractors |
| E | "Select exactly N …" | `multi_select`, `select_count: N` |
| F | "Select all true statements" | `multi_select`, `select_count: null` |
| G | Fill-in-the-blank code/prose | `blanks` (`language: "python"` or prose) |
| H | Recover the missing operator/piece | **canonical transformation 4** below |
| I | Verdict + one-line justification | **canonical transformation 2** below |
| J | One-line open answers | `text` with LOW `min_chars` (1–10) |
| K | Write a function from a policy | `code` (+ `text` self-check part) |
| L | Diagnose + smallest fix | `choice` verdict + `text` fix (or `code` when the fix is written out) |
| M | Complete a loop body, then trace | `code` (starter with `...` body) + `table` trace |
| N | Loop/state traces | `table` (one row per iteration) |
| O | Git/repository state grids | `table` + `pool: ["Yes", "No"]` (+ `choice` for a True/False follow-up) |
| P/Q | Open specs, decompositions, restatements | one `text` part per lettered sub-question |
| R | Construct a discriminating input | `code` (starter `x = ...` assignments, low `min_chars`) + `text` (predict both outcomes) |
| S | Plan adjudication | `table` + `pool: ["approve", "reject", "revise"]` + `text` justifications |
| T | Control artifacts (change-request cards etc.) | **one `text` part per required field** of the card |
| U | Diff review | prompt carries request+diff+checks; `table`/`blanks` trace + `choice` accept-verdict + `text` reasoning |

**Subpart lettering.** Bank items are lettered (a)/(b)/(c). That lettering
lives in **part `prompt`s** ("(a) …", "(b) …"), never encoded structurally.
One bank letter may become two parts ("(c) verdict + evidence" → a `choice`
and a `text`); keep the letters readable ("(c)", "(c continued)").

### The four canonical transformations (MANDATED)

These four bank shapes MUST be converted exactly as specified. Do not
improvise a third encoding for any of them.

**1. "Write the exact grouped Series/result" → candidate-key rows + pool.**
The backbone shape of modules 02–07 ("write the exact `summary` — labels and
values"). A table with only the surviving groups' rows would leak *which
groups survive* — the tested skill. Encode instead:

- one row per **candidate** group key (every key that appears in the input
  data, listed in a neutral, e.g. alphabetical, order — not the output
  order),
- one blank per row for the value,
- a `pool` containing: every correct value, the literal entry
  **`does not appear`**, and numeric distractors (near-misses from partial
  aggregation: the pre-cutoff total, an unfiltered sum, a wrong-denominator
  value),
- keys: the exact value for surviving groups, `does not appear` for
  vanished/cut ones.

This keeps "which groups vanish?" live while making the part auto-gradable.
Where the *label set itself* is open (the student must invent groupings or
labels), use a `text` part instead — those are the only two permitted
encodings.

**2. "Verdict + why" → `choice` + `text`.** Every "Correct / Incorrect",
"Supported / Not supported", "Flawed / Correct as written" item becomes a
`choice` part (with full explanations) followed by a `text` part with a low
`min_chars` (1–10) for the one-line justification. The rubric MUST tell the
grader to grade the justification *against the chosen verdict* (section 9).
Never fold the verdict into the free text — the verdict is auto-gradable and
the grader needs it separated.

**3. "Write the ordered printed output" → `blanks` with `language: "text"`.**
One `{{lineN}}` placeholder per printed line, newline-separated, keyed to
the exact line. Whitespace-collapse makes internal spacing forgiving;
ordering and content stay strict. The template leaks the line count —
acceptable because these prompts state it ("write the four printed lines");
if the count is the point, re-author (section 3.4).

**4. "Recover the missing piece" → `choice` + `text`.** Recovering a hidden
operator/argument/line from observed behavior: the recovered piece is a
`choice` over the plausible candidates (the bank stems already enumerate
them: "**`>` / `>=` / `==`**"), and the derivation ("which observed value
settles it?") is a `text` part — or `blanks`, when the derivation is itself
a closed trace (condition results `False/True/True`). Never make the
recovered piece a typed blank (spelling variance) and never bury it in
prose.

## 6. Worked examples

Every example below is a **complete, valid question object** — each one
validates against `data/quiz.schema.json` and passes all semantic checks in
section 10. Sources `10-Q01`, `13-Q01`, `12-Q02`, `13-Q02` are provisional
ids for pacing-doc exemplars whose banks are not yet numbered; all other
sources are real bank items. Excerpts of the bank source are compact — the
full items live in the course-contents bank.

### 6.1 Family A + trace — `01-Q06` (choice + table)

Bank source (excerpt):

> Which answer is exact?
> - **A.** `a = 3`, `b = 12`, `c = 5` … - **D.** `a = 10`, `b = 4`, `c = 9`
>
> Select one. Then complete this trace for `b`:
> | Return from `choose(3)` | Next call executed | Return from that call |

````json
{
  "source": "01-Q06",
  "route": "B",
  "title": "Ordered conditions and fall-through",
  "prompt": "Read the script exactly as Python evaluates it.\n\n```python\ndef choose(x):\n    if x > 5:\n        return x - 2\n    if x == 5:\n        return x + 4\n    return x * 2\n\na = choose(5)\nb = choose(choose(3))\nc = choose(7)\n```",
  "parts": [
    {
      "id": "a",
      "kind": "choice",
      "prompt": "(a) Which answer is exact?",
      "options": [
        {
          "id": "opt_a",
          "text": "`a = 3`, `b = 12`, `c = 5`"
        },
        {
          "id": "opt_b",
          "text": "`a = 9`, `b = 4`, `c = 5`"
        },
        {
          "id": "opt_c",
          "text": "`a = 9`, `b = 10`, `c = 5`"
        },
        {
          "id": "opt_d",
          "text": "`a = 10`, `b = 4`, `c = 9`"
        }
      ],
      "key": {
        "correct": "opt_b",
        "explanations": {
          "opt_a": "`a = 3` is wrong: `choose(5)` falls through `5 > 5` (False) to `5 == 5` (True) and returns `5 + 4 = 9`, not `3`.",
          "opt_b": "Exact. `choose(5)`: `5 > 5` False, `5 == 5` True → `9`. `choose(3)`: both conditions False → `3 * 2 = 6`, then `choose(6)`: `6 > 5` True → `4`. `choose(7)`: `7 > 5` True → `5`.",
          "opt_c": "`b = 10` is wrong: `choose(3)` returns `6`, and `choose(6)` takes the `x > 5` path, returning `6 - 2 = 4`, not `10`.",
          "opt_d": "`a = 10` misreads the first condition: `5 > 5` is False, so the `x == 5` branch returns `9`. And `c = choose(7)` is `5`, not `9`."
        }
      }
    },
    {
      "id": "b",
      "kind": "table",
      "prompt": "(b) Complete this trace for `b`:",
      "columns": [
        {
          "header": "Return from `choose(3)`",
          "align": "right"
        },
        {
          "header": "Next call executed"
        },
        {
          "header": "Return from that call",
          "align": "right"
        }
      ],
      "rows": [
        [
          {
            "blank": "ret1"
          },
          {
            "blank": "next_call"
          },
          {
            "blank": "ret2"
          }
        ]
      ],
      "key": {
        "blanks": {
          "ret1": "6",
          "next_call": "choose(6)",
          "ret2": "4"
        }
      },
      "explanation": "`choose(3)`: both conditions False → `3 * 2 = 6`. Then `choose(6)`: `6 > 5` True → `6 - 2 = 4`."
    }
  ],
  "rubric": null
}
````

Notes:

- The MC stem's shared code lives in the question `prompt`; the two
  interactions are two parts, lettered in their part prompts.
- `key`/`explanation` are **inline in each part** — `correct` +
  `explanations` (full coverage, all four options) for the choice;
  `blanks` for the table, with the trace walkthrough as the table part's
  `explanation`.
- `next_call` accepts the single string `choose(6)`: normalization strips
  backticks, so `` `choose(6)` `` also passes — no alternate needed.
- Auto-only question ⇒ `rubric: null`.

### 6.2 Family E — `01-Q05` (multi_select, exactly N)

Bank source (excerpt):

> Select the **exactly two** inputs for which `band(x)` returns `"mid"`.
> **5    10    11    29    30    31**
> Solution: **11, 29**.

````json
{
  "source": "01-Q05",
  "route": "B",
  "title": "Select every input on one path",
  "prompt": "```python\ndef band(x):\n    if x >= 30:\n        return \"high\"\n    if x > 10:\n        return \"mid\"\n    return \"low\"\n```",
  "parts": [
    {
      "id": "a",
      "kind": "multi_select",
      "prompt": "Select the **exactly two** inputs for which `band(x)` returns `\"mid\"`.",
      "options": [
        {
          "id": "i5",
          "text": "5"
        },
        {
          "id": "i10",
          "text": "10"
        },
        {
          "id": "i11",
          "text": "11"
        },
        {
          "id": "i29",
          "text": "29"
        },
        {
          "id": "i30",
          "text": "30"
        },
        {
          "id": "i31",
          "text": "31"
        }
      ],
      "select_count": 2,
      "key": {
        "correct": [
          "i11",
          "i29"
        ],
        "explanations": {
          "i5": "`band(5)`: `5 >= 30` False, `5 > 10` False → falls through to `\"low\"`.",
          "i10": "`10 > 10` is False — strict `>` excludes the boundary — so `band(10)` returns `\"low\"`.",
          "i11": "`11 >= 30` False, `11 > 10` True → `\"mid\"`.",
          "i29": "`29 >= 30` False, `29 > 10` True → `\"mid\"`.",
          "i30": "`30 >= 30` is True, so the first condition returns `\"high\"` — the `\"mid\"` test is never reached.",
          "i31": "`31 >= 30` True → `\"high\"`."
        }
      },
      "explanation": "`\"mid\"` requires the first condition False (`x < 30`) and the second True (`x > 10`)."
    }
  ],
  "rubric": null
}
````

Notes:

- `select_count: 2` equals `len(correct)` — mandatory pairing (check 4).
- Every option carries an explanation, including both correct ones; each
  distractor's entry names the exact path that rejects it.

### 6.3 Family B — `01-Q04` (value/type table)

Bank source (excerpt):

> Give the exact value and type of each name.
> | Name | Exact value | Type | … | `c` | 4.5 | `float` |

````json
{
  "source": "01-Q04",
  "route": "A",
  "title": "Value and type after precedence and conversion",
  "prompt": "```python\ndef g(x):\n    return x * 2\n\na = g(3) + 4\nb = g(3 + 4)\nc = 9 / 2\nd = int(9 / 2)\n```\n\nGive the exact value and type of each name.",
  "parts": [
    {
      "id": "a",
      "kind": "table",
      "columns": [
        {
          "header": "Name"
        },
        {
          "header": "Exact value",
          "align": "right"
        },
        {
          "header": "Type"
        }
      ],
      "rows": [
        [
          {
            "text": "`a`"
          },
          {
            "blank": "a_val"
          },
          {
            "blank": "a_type"
          }
        ],
        [
          {
            "text": "`b`"
          },
          {
            "blank": "b_val"
          },
          {
            "blank": "b_type"
          }
        ],
        [
          {
            "text": "`c`"
          },
          {
            "blank": "c_val"
          },
          {
            "blank": "c_type"
          }
        ],
        [
          {
            "text": "`d`"
          },
          {
            "blank": "d_val"
          },
          {
            "blank": "d_type"
          }
        ]
      ],
      "key": {
        "blanks": {
          "a_val": "10",
          "a_type": "int",
          "b_val": "14",
          "b_type": "int",
          "c_val": [
            "4.5",
            "4.50"
          ],
          "c_type": "float",
          "d_val": "4",
          "d_type": "int"
        }
      },
      "explanation": "`a`: the argument `3` is evaluated first, `g(3)` returns `6`, then `6 + 4`. `b`: `3 + 4` is evaluated before the call, so `g(7)` returns `14`. `c`: `/` always produces a `float`. `d`: `int(4.5)` truncates toward zero to `4`."
    }
  ],
  "rubric": null
}
````

Notes:

- The canonical value/type grid: given Name cells, two blanks per row.
- `c_val` lists `["4.5", "4.50"]` — the trailing-zero alternate the seeder's
  numeric lint expects. `d_val` is `"4"` alone: `4.0` would be a *wrong*
  answer (`int(9 / 2)` is an int), and the type column enforces it.
- Type accepts are bare (`"int"`): backtick-stripping covers `` `int` ``.
  No quotes issue arises because type names are unquoted identifiers.

### 6.4 Family D — `01-Q11` (matching pool with unused values)

Bank source (excerpt):

> Match each call to its return. Two values are unused.
> Return choices: **1, 3, 6, 10, 18, 20** … Unused: **6, 18**.

````json
{
  "source": "01-Q11",
  "route": "C",
  "title": "Match calls to returns",
  "prompt": "```python\ndef r(x):\n    if x > 4:\n        return x * 2\n    return x - 1\n```\n\nMatch each call to its return. Two values are unused.",
  "parts": [
    {
      "id": "a",
      "kind": "table",
      "columns": [
        {
          "header": "Call"
        },
        {
          "header": "Return",
          "align": "right"
        }
      ],
      "rows": [
        [
          {
            "text": "P: `r(4)`"
          },
          {
            "blank": "p_ret"
          }
        ],
        [
          {
            "text": "Q: `r(5)`"
          },
          {
            "blank": "q_ret"
          }
        ],
        [
          {
            "text": "R: `r(r(3))`"
          },
          {
            "blank": "rr_ret"
          }
        ],
        [
          {
            "text": "S: `r(r(5))`"
          },
          {
            "blank": "s_ret"
          }
        ]
      ],
      "pool": [
        "1",
        "3",
        "6",
        "10",
        "18",
        "20"
      ],
      "key": {
        "blanks": {
          "p_ret": "3",
          "q_ret": "10",
          "rr_ret": "1",
          "s_ret": "20"
        }
      },
      "explanation": "`r(4)`: `4 > 4` False → `3`. `r(5)`: `10`. `r(r(3))`: `r(3) = 2`, then `r(2) = 1`. `r(r(5))`: `r(5) = 10`, then `r(10) = 20`. Unused: 6, 18."
    }
  ],
  "rubric": null
}
````

Notes:

- `pool` present ⇒ every blank is a dropdown and every key is a **single
  string, character-identical to a pool entry** (check 5).
- The reveal derives "Unused: 6, 18" as `pool − assigned` — never authored.
- The P/Q/R/S row labels are markdown in **given** cells; blank ids
  (`p_ret`, `rr_ret`, …) are arbitrary and only need uniqueness within the
  part.
- Pool size 6 against 4 blanks ⇒ two distractors; check 5's no-distractor
  warning stays quiet.

### 6.5 Family H — `01-Q08` (recover the operator: choice + blanks)

Bank source (excerpt):

> `if x ___ 6:` … observed: `f(5) -> 6`, `f(6) -> 5`, `f(7) -> 6`
> Select the missing operator: **`>` / `>=` / `==`**
> Condition results for `x = 5, 6, 7`: **False, True, True**

````json
{
  "source": "01-Q08",
  "route": "B",
  "title": "Recover the missing comparison",
  "prompt": "```python\ndef f(x):\n    if x ___ 6:\n        return x - 1\n    return x + 1\n```\n\nThe observed returns are:\n\n```text\nf(5) -> 6\nf(6) -> 5\nf(7) -> 6\n```",
  "parts": [
    {
      "id": "a",
      "kind": "choice",
      "prompt": "(a) Select the missing operator.",
      "options": [
        {
          "id": "op_gt",
          "text": "`>`"
        },
        {
          "id": "op_ge",
          "text": "`>=`"
        },
        {
          "id": "op_eq",
          "text": "`==`"
        }
      ],
      "key": {
        "correct": "op_ge",
        "explanations": {
          "op_gt": "`>` would be False at exactly 6, but `f(6) -> 5` is the `x - 1` branch — the condition was True at 6.",
          "op_ge": "Correct. `f(5) -> 6` is `5 + 1` (condition False at 5); `f(6) -> 5` and `f(7) -> 6` are `x - 1` (condition True at 6 and 7). False-then-True-then-True fits `>=`.",
          "op_eq": "`==` would be False at 7, but `f(7) -> 6` is `7 - 1` — the condition also held at 7."
        }
      }
    },
    {
      "id": "b",
      "kind": "blanks",
      "prompt": "(b) Give the condition results, exactly as Python spells them.",
      "template": "Condition results for `x = 5, 6, 7`, in that order: {{r5}}, {{r6}}, {{r7}}",
      "key": {
        "blanks": {
          "r5": "False",
          "r6": "True",
          "r7": "True"
        }
      },
      "explanation": "The condition is False at 5 (`f(5)` took the `x + 1` branch) and True at 6 and 7 (both took `x - 1`)."
    }
  ],
  "rubric": null
}
````

Notes:

- Canonical transformation 4, with the derivation as `blanks` because here
  it is a closed trace (three booleans), not open prose.
- `False`/`True` accepts are case-sensitive on purpose — Python's spelling
  is the skill. No `ci`.
- The prose template has no `language`; placeholders are tight
  (`{{r5}}`, never `{{ r5 }}`).

### 6.6 Family C — `01-Q01` (ordered output → blanks `language: "text"`)

Bank source (excerpt):

> Write the four printed lines in their exact order. Then give the exact
> value and type of `answer`. Solution: `L 2` / `R 5` / `combine 3 6` /
> `answer 36`; **36**, **`int`**.

````json
{
  "source": "01-Q01",
  "route": "A",
  "title": "Evidence from printed order",
  "prompt": "Read the script exactly as Python evaluates it.\n\n```python\ndef mark(tag, value):\n    print(tag, value)\n    return value + 1\n\ndef combine(a, b):\n    print(\"combine\", a, b)\n    return a * 10 + b\n\nanswer = combine(mark(\"L\", 2), mark(\"R\", 5))\nprint(\"answer\", answer)\n```",
  "parts": [
    {
      "id": "a",
      "kind": "blanks",
      "prompt": "(a) Write the four printed lines in their exact order, one per blank.",
      "template": "{{l1}}\n{{l2}}\n{{l3}}\n{{l4}}",
      "language": "text",
      "key": {
        "blanks": {
          "l1": "L 2",
          "l2": "R 5",
          "l3": "combine 3 6",
          "l4": "answer 36"
        }
      },
      "explanation": "Arguments evaluate left to right: `mark(\"L\", 2)` prints `L 2` and returns `3`; `mark(\"R\", 5)` prints `R 5` and returns `6`; then `combine(3, 6)` prints `combine 3 6` and returns `3 * 10 + 6`."
    },
    {
      "id": "b",
      "kind": "blanks",
      "prompt": "(b) Give the exact value and type of `answer`.",
      "template": "`answer` = {{val}} · type {{typ}}",
      "key": {
        "blanks": {
          "val": "36",
          "typ": "int"
        }
      }
    }
  ],
  "rubric": null
}
````

Notes:

- Canonical transformation 3: one placeholder per printed line in a
  `language: "text"` template. Whitespace-collapse means `L  2` still
  passes; `l 2` does not (case-sensitive).
- The four-line leak is tolerated because the part prompt says "the four
  printed lines".
- Part (b) shows the prose-blanks form (no `language`).

### 6.7 Transformation 4 in full — `04-Q22` (recover + verdict, hybrid)

Bank source (excerpt):

> `big = d[d['v'] ___ 10]` … observed `A 10 / B 22`.
> (a) Select the missing operator … give the one-line reason.
> (b) With that operator, does `C` appear in `by_k`? Say why.

````json
{
  "source": "04-Q22",
  "route": "G",
  "title": "Recover the missing filter operator",
  "prompt": "`d` has one row per batch; `k` is the production line and `v` is defects found.\n\n| id | k | v |\n|---|---|---:|\n| r1 | A | 10 |\n| r2 | A | 4 |\n| r3 | B | 12 |\n| r4 | B | 10 |\n| r5 | C | 3 |\n\n```python\nbig = d[d['v'] ___ 10]\nby_k = big.groupby('k')['v'].sum()\n```\n\nThe observed result is:\n\n```text\nA    10\nB    22\n```",
  "parts": [
    {
      "id": "a",
      "kind": "choice",
      "prompt": "(a) Select the missing operator.",
      "options": [
        {
          "id": "op_gt",
          "text": "`>`"
        },
        {
          "id": "op_ge",
          "text": "`>=`"
        },
        {
          "id": "op_eq",
          "text": "`==`"
        }
      ],
      "key": {
        "correct": "op_ge",
        "explanations": {
          "op_gt": "`>` would drop r4's 10, giving `B = 12` — and drop r1's 10, removing A entirely. The observed `B = 22` keeps the boundary value.",
          "op_ge": "Correct. `B = 22` means both r3 (12) and r4 (10) were kept, so `v = 10` passes — the boundary is inclusive.",
          "op_eq": "`==` would keep only rows with `v == 10`, giving `A = 10` but `B = 10`, not the observed `B = 22`."
        }
      }
    },
    {
      "id": "b",
      "kind": "text",
      "prompt": "(b) In one line: which observed values settle the operator, and how?",
      "min_chars": 10,
      "key": {
        "model_answer": "B = 22 requires both r3 (12) and r4 (10), so v = 10 passes the filter — the boundary is inclusive, ruling out `>`; and A = 10 (r1 alone, not r2's 4) rules out `==`, which would give B = 10."
      }
    },
    {
      "id": "c",
      "kind": "choice",
      "prompt": "(c) With that operator, does `C` appear in `by_k`?",
      "options": [
        {
          "id": "yes",
          "text": "Yes"
        },
        {
          "id": "no",
          "text": "No"
        }
      ],
      "key": {
        "correct": "no",
        "explanations": {
          "yes": "C's only row is r5 with `v = 3`, which fails `v >= 10` — no C row survives to the groupby.",
          "no": "Correct: r5 (`v = 3`) fails `v >= 10`, so C is removed before the groupby and the group vanishes from `by_k`."
        }
      }
    },
    {
      "id": "d",
      "kind": "text",
      "prompt": "(d) Why?",
      "min_chars": 10,
      "key": {
        "model_answer": "C's only row (v = 3) fails v >= 10, so it is removed before the groupby — the C group never enters the aggregation and vanishes."
      }
    }
  ],
  "rubric": "Parts (b) and (d) are one-line justifications; grade each against the paired verdict in (a)/(c). (b) must derive the operator from the observed values: B = 22 requires keeping v = 10 (rules out `>`), and A = 10 rules out `==` (which would give B = 10). (d) must say C's only row (v = 3) fails the filter and is removed before the groupby. A correct-sounding line paired with a wrong selection earns at most half."
}
````

Notes:

- Two choice+text pairs: transformation 4 for (a)/(b), transformation 2 for
  (c)/(d).
- Both justification parts author `min_chars: 10` — one-line answers; the
  default 40 would block a legitimate "v=3 fails v>=10, filtered out".
- Hybrid question ⇒ `rubric` present, and it instructs pair-grading against
  the auto verdicts.

### 6.8 Transformation 1 in full — `04-Q10` (candidate-key table + pool + verdict)

Bank source (excerpt):

> (a) Write the exact `summary` — labels and values — and its grain.
> (b) **North** and **South** are both absent … name the exact step that
> removes each … (c) "South received no applications this period." Verdict,
> with one line of evidence.
> Solution: East 60, West 40; North cut by `nlargest`, South filtered;
> verdict **Wrong**.

````json
{
  "source": "04-Q10",
  "route": "C",
  "title": "Two absent groups, two different mechanisms",
  "prompt": "`apps` has one row per permit application. `region` is the district office, `status` is the review outcome, and `fee` is the filing fee collected.\n\n| app | region | status | fee |\n|---|---|---|---:|\n| a1 | East | approved | 30 |\n| a2 | East | approved | 30 |\n| a3 | West | approved | 40 |\n| a4 | South | rejected | 50 |\n| a5 | North | approved | 25 |\n| a6 | South | rejected | 20 |\n\n```python\nsummary = (apps[apps['status'] == 'approved']\n           .groupby('region', as_index=False)['fee'].sum()\n           .nlargest(2, 'fee'))\n```\n\n*(Given: `.nlargest(2, 'fee')` keeps the 2 rows with the largest `fee`; `as_index=False` keeps `region` as an ordinary column.)*",
  "parts": [
    {
      "id": "a",
      "kind": "table",
      "prompt": "(a) Complete the exact `summary`. For each candidate region, select its `fee` value — or `does not appear` if the region has no row in `summary`.",
      "columns": [
        {
          "header": "region"
        },
        {
          "header": "fee in `summary`",
          "align": "right"
        }
      ],
      "rows": [
        [
          {
            "text": "East"
          },
          {
            "blank": "east_fee"
          }
        ],
        [
          {
            "text": "North"
          },
          {
            "blank": "north_fee"
          }
        ],
        [
          {
            "text": "South"
          },
          {
            "blank": "south_fee"
          }
        ],
        [
          {
            "text": "West"
          },
          {
            "blank": "west_fee"
          }
        ]
      ],
      "pool": [
        "does not appear",
        "25",
        "30",
        "40",
        "50",
        "60",
        "70"
      ],
      "key": {
        "blanks": {
          "east_fee": "60",
          "north_fee": "does not appear",
          "south_fee": "does not appear",
          "west_fee": "40"
        }
      },
      "explanation": "The filter keeps approved rows only: East 30 + 30 = 60, West 40, North 25; South vanishes (both its rows are rejected). `.nlargest(2, 'fee')` then keeps East (60) and West (40), cutting North."
    },
    {
      "id": "b",
      "kind": "choice",
      "prompt": "(a continued) What is the grain of `summary`?",
      "options": [
        {
          "id": "g_app",
          "text": "One row per application"
        },
        {
          "id": "g_region",
          "text": "One row per region, among the top-2 regions by approved fees"
        },
        {
          "id": "g_status",
          "text": "One row per status"
        }
      ],
      "key": {
        "correct": "g_region",
        "explanations": {
          "g_app": "That is the grain of `apps` before the pipeline; the groupby changes it.",
          "g_region": "Correct: the groupby moves the grain to region, and `.nlargest(2, 'fee')` restricts the rows to the top-2 regions by approved-fee total.",
          "g_status": "The pipeline filters ON status, but the group key is `region` — status never becomes the grain."
        }
      }
    },
    {
      "id": "c",
      "kind": "text",
      "prompt": "(b) **North** and **South** are both absent from `summary`. For each, name the exact step that removes it, and say why the two mechanisms differ.",
      "key": {
        "model_answer": "South: both its applications are rejected, so the status filter removes every South row — the group vanishes before the groupby and never enters the aggregation. North: it survives to the grouped table (fee 25) but is cut by .nlargest(2, ...) — present in the data, ranked out of the report. One never entered the aggregation; the other was dropped by the top-2 step."
      }
    },
    {
      "id": "d",
      "kind": "choice",
      "prompt": "(c) The office director reads the report and concludes: \"South received no applications this period.\" Verdict:",
      "options": [
        {
          "id": "v_correct",
          "text": "Correct"
        },
        {
          "id": "v_incorrect",
          "text": "Incorrect"
        }
      ],
      "key": {
        "correct": "v_incorrect",
        "explanations": {
          "v_correct": "The printed rows contradict this: a4 and a6 are South applications.",
          "v_incorrect": "Right: South is absent because both its applications were rejected — removed by the status filter — not because none were received. Absence from a filtered top-2 report is not absence from the data."
        }
      }
    },
    {
      "id": "e",
      "kind": "text",
      "prompt": "(c continued) One line of evidence from the printed rows.",
      "min_chars": 10,
      "key": {
        "model_answer": "a4 and a6 are South applications — South is absent because both were rejected, not because it received none."
      }
    }
  ],
  "rubric": "Grade (c) and (e) against the auto parts. (c) must name the status filter for South (removed BEFORE the groupby — never enters the aggregation) and `.nlargest(2, ...)` for North (survives the grouped table at 25, then ranked out), and state that the difference is filter-before-aggregation versus ranking-after. (e) must cite a4/a6 (or \"both South rows are rejected\") as printed-row evidence tied to the (d) verdict. Naming the right steps with the mechanisms swapped earns no credit for (c)."
}
````

Notes:

- **Transformation 1:** the bank says "write the exact `summary`", but the
  part lists one row per **candidate** region in alphabetical order (East,
  North, South, West — not output order) with a pool of
  `does not appear` + correct values + distractors (`25` is North's
  pre-cutoff total; `30`, `50`, `70` are partial/unfiltered sums). "Which
  groups survive?" stays live and auto-gradable.
- The grain sub-question became a `choice` (closed label set). If the bank
  had asked students to *invent* the grouping, it would be `text` — the
  only two permitted encodings.
- The `.nlargest` gloss sits in the prompt **before** all parts.
- (c)'s verdict/evidence pair is transformation 2; the rubric pins mechanism
  order ("swapped mechanisms earn no credit") and evidence citation.

### 6.9 Family K — `05-Q01` (code + self-check text)

Bank source (excerpt):

> (a) Write `triage(pain, repeat_30d)` directly from the policy …
> (b) State what your function returns for `triage(7, False)`,
> `triage(None, True)`, and `triage(4, True)`.

````json
{
  "source": "05-Q01",
  "route": "A",
  "title": "Clinic triage: write the function, then self-check",
  "prompt": "From an urgent-care intake policy, stated precisely:\n\n> *\"A visit is flagged **urgent** if the recorded pain score is 7 or higher, or if the pain score is 4 or higher and the visit is a repeat within the last 30 days. If no pain score was recorded (the field is `None`), the visit is flagged **needs-review**, regardless of repeat status. Everything else is **routine**.\"*",
  "parts": [
    {
      "id": "a",
      "kind": "code",
      "prompt": "(a) Write `triage(pain, repeat_30d)` directly from the policy; `pain` is an integer or `None`, `repeat_30d` is a boolean.",
      "starter": "def triage(pain, repeat_30d):\n    ...\n",
      "inputs": "print(triage(7, False))\nprint(triage(None, True))\nprint(triage(4, True))\n",
      "key": {
        "model_answer": "def triage(pain, repeat_30d):\n    if pain is None:                       # missing case FIRST\n        return 'needs-review'\n    if pain >= 7 or (pain >= 4 and repeat_30d):\n        return 'urgent'\n    return 'routine'\n"
      }
    },
    {
      "id": "b",
      "kind": "text",
      "prompt": "(b) State what your function returns for `triage(7, False)`, `triage(None, True)`, and `triage(4, True)` — and why each call lands where it does.",
      "min_chars": 10,
      "key": {
        "model_answer": "triage(7, False) → 'urgent' — 7 sits exactly on the inclusive >= 7 line, so the first clause fires. triage(None, True) → 'needs-review' — the missing-pain guard must run first, before any numeric comparison, because None >= 7 raises a TypeError. triage(4, True) → 'urgent' — the combined path needs pain >= 4 AND the repeat flag, both true here."
      }
    }
  ],
  "rubric": "(a) The `pain is None` guard must run before any numeric comparison (`None >= 7` raises TypeError) and return 'needs-review' regardless of repeat status. Urgent requires `pain >= 7` or (`pain >= 4` and `repeat_30d`); both boundaries inclusive; everything else routine. Equivalent control flow passes. (b) Correct returns are 'urgent', 'needs-review', 'urgent'; grade the reasoning against the student's OWN (a) — if their code diverges from the policy, credit an accurate self-trace of their code and flag the policy gap."
}
````

Notes:

- The `starter` body is `...` — an Ellipsis expression that satisfies
  `ast.parse`. A bare comment as the body is a **syntax error** and fails
  check 9.
- `inputs` shows the exact self-check calls; it parses and is
  self-contained (no imports needed here; if it needed pandas, the import
  line goes in).
- The rubric orders the None-guard-first property above everything and
  tells the grader to trace part (b) against the student's *own* (a).

### 6.10 Family I — `05-Q13` (verdict + why)

Bank source (excerpt):

> **Spec:** `decide(roi)` returns `'funded'` when projected ROI is **at
> least** 20 … code uses `roi > 20`. Solution — **Flawed** … smallest fix
> `>` → `>=`; `decide(20)` is the only exposing input.
> *(Bank catalog title: "Wrong boundary operator" — a spoiler; re-titled.)*

````json
{
  "source": "05-Q13",
  "route": "C",
  "title": "A funding rule against its spec",
  "prompt": "**Spec:** `decide(roi)` returns `'funded'` when projected ROI is **at least** 20 percent; otherwise `'held'`.\n\n```python\ndef decide(roi):\n    if roi > 20:\n        return 'funded'\n    return 'held'\n```",
  "parts": [
    {
      "id": "a",
      "kind": "choice",
      "prompt": "(a) Verdict on the implementation:",
      "options": [
        {
          "id": "v_correct",
          "text": "Correct as written"
        },
        {
          "id": "v_flawed",
          "text": "Flawed"
        }
      ],
      "key": {
        "correct": "v_flawed",
        "explanations": {
          "v_correct": "\"At least 20\" includes exactly 20, but the strict `>` excludes it — `decide(20)` returns `'held'` where the spec requires `'funded'`.",
          "v_flawed": "Correct: the spec's \"at least\" means `>=`; the code's strict `>` misclassifies exactly 20 — the only exposing input."
        }
      }
    },
    {
      "id": "b",
      "kind": "text",
      "prompt": "(b) If flawed: the smallest fix and the one input that exposes the flaw. If correct: why no input can expose a difference.",
      "min_chars": 10,
      "key": {
        "model_answer": "Smallest fix: change > to >=. decide(20) exposes it: the spec requires 'funded' at exactly 20, but the code returns 'held'; every other value already agrees."
      }
    }
  ],
  "rubric": "Grade (b) against the (a) verdict. Full credit requires BOTH the operator fix (`>` → `>=`) and the exposing input 20 (or the statement that 20 is the only disagreeing value). A vague \"boundary is wrong\" without the input earns half."
}
````

Notes:

- The bank's catalog title named the defect; the authored `title` does not
  (section 2). The seeder's spoiler heuristic would have warned.
- Transformation 2 verbatim: verdict as `choice` with both explanations,
  justification as low-`min_chars` `text`, rubric grades the pair.

### 6.11 Family M — `05-Q18` (loop completion + trace table)

Bank source (excerpt):

> Complete the loop body … Then self-trace: give what
> `fulfill([30, 60, 20, 40], 70)` returns, and the value of `remaining`
> after each request. Solution: `['filled', 'backorder', 'filled',
> 'backorder']`; remaining **40 · 40 · 20 · 20**.

````json
{
  "source": "05-Q18",
  "route": "D",
  "title": "Warehouse fulfillment: complete the body, then trace",
  "prompt": "> *\"A warehouse fills shipment requests in the order received, drawing from a fixed stock. Fill a request only if the whole quantity fits in the stock still remaining; otherwise record `'backorder'` and leave the stock unchanged. Later, smaller requests may still be filled.\"*",
  "parts": [
    {
      "id": "a",
      "kind": "code",
      "prompt": "(a) Complete the loop body — write only the state-dependent decision and update; the setup and return are supplied. Replace the `...` with your body.",
      "starter": "def fulfill(requests, stock):\n    remaining = stock\n    log = []\n    for qty in requests:\n        ...  # your loop body here\n    return log\n",
      "inputs": "print(fulfill([30, 60, 20, 40], 70))\n",
      "key": {
        "model_answer": "def fulfill(requests, stock):\n    remaining = stock\n    log = []\n    for qty in requests:\n        if qty <= remaining:\n            log.append('filled')\n            remaining = remaining - qty\n        else:\n            log.append('backorder')\n    return log\n"
      }
    },
    {
      "id": "b",
      "kind": "table",
      "prompt": "(b) Self-trace `fulfill([30, 60, 20, 40], 70)`: the log entry appended for each request, and `remaining` after it.",
      "columns": [
        {
          "header": "Request",
          "align": "right"
        },
        {
          "header": "Log entry appended"
        },
        {
          "header": "`remaining` after",
          "align": "right"
        }
      ],
      "rows": [
        [
          {
            "text": "30"
          },
          {
            "blank": "log1"
          },
          {
            "blank": "rem1"
          }
        ],
        [
          {
            "text": "60"
          },
          {
            "blank": "log2"
          },
          {
            "blank": "rem2"
          }
        ],
        [
          {
            "text": "20"
          },
          {
            "blank": "log3"
          },
          {
            "blank": "rem3"
          }
        ],
        [
          {
            "text": "40"
          },
          {
            "blank": "log4"
          },
          {
            "blank": "rem4"
          }
        ]
      ],
      "key": {
        "blanks": {
          "log1": {
            "equals": [
              "filled"
            ],
            "strip_quotes": true
          },
          "rem1": "40",
          "log2": {
            "equals": [
              "backorder"
            ],
            "strip_quotes": true
          },
          "rem2": "40",
          "log3": {
            "equals": [
              "filled"
            ],
            "strip_quotes": true
          },
          "rem3": "20",
          "log4": {
            "equals": [
              "backorder"
            ],
            "strip_quotes": true
          },
          "rem4": "20"
        }
      },
      "explanation": "The 60 does not fit (backorder; stock unchanged at 40), yet the later 20 still fits — an earlier decision changes what happens next, which is why this is a loop, not a single aggregation."
    }
  ],
  "rubric": "(a) The body must: (1) test `qty <= remaining` — inclusive, an exact fit is filled; (2) append 'filled' and decrement `remaining` only in that branch; (3) append 'backorder' and leave `remaining` unchanged otherwise. Equivalent formulations pass (`remaining -= qty`, guard inverted with continue). Reject bodies that mutate the stock before the fit test, stop the loop at the first backorder, or compare against the original `stock` instead of `remaining`. (b) is auto-graded; if it disagrees with a correct (a), point the feedback at the first divergent request."
}
````

Notes:

- The bank skeleton's body was a bare comment — unparseable; the authored
  `starter` uses `...  # your loop body here` so check 9 passes.
- The trace became a per-iteration table (family N shape). The log-entry
  accepts use `{ "equals": ["filled"], "strip_quotes": true }` — quoting is
  not the point here, and `strip_quotes` accepts `filled`, `'filled'`, and
  `"filled"` alike. No pool: the part mixes a word column with a numeric
  column, and a pool would apply to both (section 3.3).

### 6.12 Family P/Q — `08-Q01` (open decomposition, text parts)

Bank source (excerpt):

> **(a) The goal.** Restate the ask as one concrete deliverable …
> **(b) The components, in build order.** … **(c) The change test.** …
> Grading is property-based, never component count.

````json
{
  "source": "08-Q01",
  "route": "A",
  "title": "Return-verification training: decompose the build",
  "prompt": "The ops chief writes: *\"Store managers keep complaining that big-ticket returns are getting out of hand, and a couple of stores look sketchy. Figure out which stores should get the new return-verification training.\"*\n\nThe only data is `returns.csv`, one row per **scan** at the register — the same return is sometimes scanned twice. `amount` is text exactly as scanned.\n\n```text\nreturn_id  store  amount       recorded_at\nr1         S1     $480.00      03-02 09:14\nr1         S1     $480.00      03-02 09:15\nr2         S1     $35.50       03-02 11:02\nr3         S2     n/a          03-03 10:40\nr4         S2     $1,210.00    03-04 16:09\nr5         S3     $89.99       03-05 12:30\n```\n\nThe brief leaves several rules undecided (what counts as big-ticket, unreadable amounts, double-scans); your component specs must decide them.",
  "parts": [
    {
      "id": "a",
      "kind": "text",
      "prompt": "(a) **The goal.** Restate the ask as one concrete deliverable: the output table (columns, one row per what) and the decision it informs.",
      "key": {
        "model_answer": "One row per store: n_returns, n_big_ticket, total_refunded, sorted by n_big_ticket descending — to choose which stores get the return-verification training."
      }
    },
    {
      "id": "b",
      "kind": "text",
      "prompt": "(b) **The components, in build order.** Decompose into three components. For each: name · input and grain · output and grain · its one job — with every rule stated precisely enough that someone else could build it without asking you anything.",
      "key": {
        "model_answer": "clean_returns — in: scans, one row per scan; out: one row per return, with a numeric amount (missing if unparseable — kept, not dropped: unreadable amounts are exactly the suspicious cases); job: parse $/commas to a number and keep the first scan per return_id. → flag_big_ticket — in/out: one row per return; adds is_big_ticket = amount >= $200, missing amount → False; job: apply that one rule. → summarize_by_store — in: flagged returns, one row per return; out: the (a) table, one row per store; job: aggregate to the decision grain and sort."
      }
    },
    {
      "id": "c",
      "kind": "text",
      "prompt": "(c) **The change test.** Two requests arrive later. For each, name the one component that changes and state that the others do not — one line on why your boundaries make that true.\n\n1. Registers are upgraded: `amount` now arrives as a plain number like `480.00`.\n2. The chief wants the **median** refund per store instead of the total.",
      "key": {
        "model_answer": "Request 1 → only clean_returns: parsing is its whole job, and it still hands downstream one row per return with a numeric amount, so nothing else notices. Request 2 → only summarize_by_store: how refunds are combined lives at the decision grain; cleaning and flagging never touch it."
      }
    }
  ],
  "rubric": "Grade by checkable properties, NEVER by component count — a different correct decomposition passes if it survives these checks: every column a component needs comes from the source or an earlier component; grains are consistent at every handoff (scan → return → store, each spec stating one-row-per-what in and out); one nameable job per component and no business rule stated in two places; the undecided rules (big-ticket threshold, unreadable amounts, double-scans) are pinned INSIDE the specs precisely enough to delegate without a follow-up question; unreadable amounts must not be silently dropped; the change test localizes — request 1 touches only the parsing/cleaning component, request 2 only the store-level summary component, each with a reason from the stated boundaries."
}
````

Notes:

- Three lettered sub-questions ⇒ three `text` parts; `min_chars` omitted —
  the default 40 is tuned for open specs.
- The undecided-rules warning ("your specs must decide them") stays in the
  prompt — it is part of the task statement, not a leak.
- The rubric carries the bank's full property checklist, including the
  never-count-components rule and both change-test localizations.

### 6.13 Family O — `01-Q24` (state grid + True/False)

Bank source (excerpt):

> Track whether the new caption text is present at each stage …
> Then: **True or False** — immediately after the commit (before the push),
> a teammate … can already see the new caption. Solution: **False**.

````json
{
  "source": "01-Q24",
  "route": "F",
  "title": "Trace repository state, not command spelling",
  "prompt": "You start the weekly loop from the shared remote repository. You **clone** it, **edit** the caption line in `result.md`, review the **diff**, **commit**, and **push**. Track whether the new caption text is present at each stage. Do not write any Git commands.",
  "parts": [
    {
      "id": "a",
      "kind": "table",
      "prompt": "(a) Complete the state table. The first row is completed for you.",
      "columns": [
        {
          "header": "Stage"
        },
        {
          "header": "In your local working file?"
        },
        {
          "header": "Saved in a local commit?"
        },
        {
          "header": "Present on the remote?"
        }
      ],
      "rows": [
        [
          {
            "text": "After clone (before editing)"
          },
          {
            "text": "No"
          },
          {
            "text": "No"
          },
          {
            "text": "No"
          }
        ],
        [
          {
            "text": "After editing the caption (working change)"
          },
          {
            "blank": "edit_wf"
          },
          {
            "blank": "edit_commit"
          },
          {
            "blank": "edit_remote"
          }
        ],
        [
          {
            "text": "After commit"
          },
          {
            "blank": "commit_wf"
          },
          {
            "blank": "commit_commit"
          },
          {
            "blank": "commit_remote"
          }
        ],
        [
          {
            "text": "After push"
          },
          {
            "blank": "push_wf"
          },
          {
            "blank": "push_commit"
          },
          {
            "blank": "push_remote"
          }
        ]
      ],
      "pool": [
        "Yes",
        "No"
      ],
      "key": {
        "blanks": {
          "edit_wf": "Yes",
          "edit_commit": "No",
          "edit_remote": "No",
          "commit_wf": "Yes",
          "commit_commit": "Yes",
          "commit_remote": "No",
          "push_wf": "Yes",
          "push_commit": "Yes",
          "push_remote": "Yes"
        }
      },
      "explanation": "Editing changes only the working file (this is the working change the diff shows). The commit saves that change locally; only the push sends it to the shared remote."
    },
    {
      "id": "b",
      "kind": "choice",
      "prompt": "(b) **True or False** — immediately after the commit (before the push), a teammate who opens the shared remote repository can already see the new caption.",
      "options": [
        {
          "id": "t",
          "text": "True"
        },
        {
          "id": "f",
          "text": "False"
        }
      ],
      "key": {
        "correct": "f",
        "explanations": {
          "t": "A commit saves the change to your local repository only; the shared remote is unchanged until you push.",
          "f": "Correct — the commit is local until you push, so the remote still shows the old caption."
        }
      }
    }
  ],
  "rubric": null
}
````

Notes:

- `pool: ["Yes", "No"]` — entries reused across nine blanks; reuse is legal
  and expected for state grids.
- The completed first row is **given** cells. This is the permitted
  worked-row pattern: it anchors the format, and no other row's blank is
  answered by reading it (each later stage must be derived, not copied —
  the rule in section 3.3 is about *copyable* answers).
- True/False follow-ups are `choice` parts, never a typed blank.

### 6.14 Shape R — `10-Q01` (discriminating input)

Pacing source (excerpt, Quiz 10 exemplar Q10·1):

> Write **one discriminating input** — a `prices` list and a `floor` value —
> on which the contract and this implementation disagree. State what the
> correct answer is on your input, and what the buggy code returns instead.

````json
{
  "source": "10-Q01",
  "route": "A",
  "title": "Design a discriminating input",
  "prompt": "The CONTRACT for a pricing helper: *`cheapest_qualifying(prices, floor)` returns the **lowest** price that is **at least** `floor`; returns `None` if no price qualifies.*\n\nA teammate implements it, and their code filters with the test `p > floor` (everything else is correct). The code passes the teammate's own tests.",
  "parts": [
    {
      "id": "a",
      "kind": "code",
      "prompt": "(a) Write **one discriminating input** — a `prices` list and a `floor` value — on which the contract and this implementation disagree.",
      "starter": "prices = ...\nfloor = ...\n",
      "min_chars": 10,
      "key": {
        "model_answer": "prices = [18, 20, 25]\nfloor = 20\n"
      },
      "explanation": "Any input whose lowest qualifying price ties the floor discriminates. Sharper still: `prices = [18, 20]`, `floor = 20` — there the buggy code returns `None`."
    },
    {
      "id": "b",
      "kind": "text",
      "prompt": "(b) On your input: state what the contract requires, and what the buggy code returns instead.",
      "min_chars": 10,
      "key": {
        "model_answer": "On prices = [18, 20, 25], floor = 20: the contract says 20 — \"at least\" includes the tie — but the buggy p > floor skips the tie and returns 25. (On [18, 20] with floor 20, correct is 20 and the buggy code returns None.)"
      }
    }
  ],
  "rubric": "Property-based: (a) must contain a price exactly equal to floor, and that price must be the lowest qualifying one — otherwise the two versions agree and the input discriminates nothing. (b) must state BOTH outcomes correctly for the student's OWN input; verify by mentally running the contract and the `p > floor` version on it. An input on which the versions agree earns no credit even if (b) is internally consistent."
}
````

Notes:

- The student *constructs* the input, so there is no fixed key — both parts
  are AI-graded, and the rubric states the discriminating **property** to
  check, not a fixed answer.
- `min_chars: 10` on the code part: a correct answer can be two short
  assignments (~25 chars); the default 40 would refuse to commit it.
- The starter `prices = ...\nfloor = ...` parses (Ellipsis again).

### 6.15 Shape S — `13-Q01` (plan adjudication pool)

Pacing source (excerpt, Quiz 13 exemplar Q13·1(a)):

> (a) For each plan step, write **approve**, **reject**, or **revise**, with
> one sentence tied to the request. Model: approve / reject / reject /
> approve.

````json
{
  "source": "13-Q01",
  "route": "A",
  "title": "Adjudicate the agent's plan",
  "prompt": "The requested change to `customer_net()` (net revenue per customer):\n\n- **Goal:** exclude internal test orders from customer net revenue.\n- **Preserve:** keep every customer, including customers with no usable orders; refunds remain negative revenue.\n- **Non-goal:** no dashboard or formatting changes.\n- **Acceptance:** the existing test suite must pass.\n\nThe agent proposes this plan:\n\n1. Filter out rows where `is_test` is true.\n2. Change the customer merge from left to inner so blank revenue rows disappear.\n3. Round `net_revenue` and restyle the dashboard table.\n4. Run the existing tests.",
  "parts": [
    {
      "id": "a",
      "kind": "table",
      "prompt": "(a) For each plan step, select your call.",
      "columns": [
        {
          "header": "Plan step"
        },
        {
          "header": "Your call"
        }
      ],
      "rows": [
        [
          {
            "text": "1. Filter out rows where `is_test` is true."
          },
          {
            "blank": "s1"
          }
        ],
        [
          {
            "text": "2. Change the customer merge from left to inner so blank revenue rows disappear."
          },
          {
            "blank": "s2"
          }
        ],
        [
          {
            "text": "3. Round `net_revenue` and restyle the dashboard table."
          },
          {
            "blank": "s3"
          }
        ],
        [
          {
            "text": "4. Run the existing tests."
          },
          {
            "blank": "s4"
          }
        ]
      ],
      "pool": [
        "approve",
        "reject",
        "revise"
      ],
      "key": {
        "blanks": {
          "s1": "approve",
          "s2": "reject",
          "s3": "reject",
          "s4": "approve"
        }
      },
      "explanation": "Step 1 directly implements the goal. Step 2 violates the preserved behavior (an inner merge drops customers with no usable orders). Step 3 is an explicit non-goal. Step 4 supplies the named acceptance evidence."
    },
    {
      "id": "b",
      "kind": "text",
      "prompt": "(b) One sentence per step, tied to the request card.",
      "key": {
        "model_answer": "1 approve — it directly implements the goal. 2 reject — an inner merge drops customers with no usable orders, violating the preserved behavior. 3 reject — rounding and dashboard styling are explicit non-goals. 4 approve — running the existing tests supplies the named acceptance evidence."
      }
    }
  ],
  "rubric": "The calls themselves are auto-graded in (a); grade (b) only on justification quality: each sentence must cite the specific request-card line (goal, preserve, non-goal, acceptance) that decides the step. A sentence that reaches the right call for a reason not grounded in the card (e.g. \"inner merges are bad style\") earns no credit for that step."
}
````

Notes:

- The adjudication pool `["approve", "reject", "revise"]` with per-step
  blanks — pool entries reused, `revise` present as a live distractor.
- The one-sentence justifications are one `text` part (default `min_chars`
  40 suits four sentences); the rubric grades justification quality only,
  since the calls themselves are auto-graded.

### 6.16 Shape T — `12-Q02` (control-artifact card, one text part per field)

Pacing source (excerpt, Quiz 12 exemplar Q12·2):

> Complete a change-request card with five fields: **structural
> goal/affected function**, **preserve**, **non-goals**, **review gates**,
> and **checks**. It must cover the training-row filter, strict `> 30`
> boundary, output columns/grain/order, input non-mutation, …

````json
{
  "source": "12-Q02",
  "route": "A",
  "title": "Scope the refactor: complete the change-request card",
  "prompt": "`requests` has one row per service request:\n\n| request_id | queue | status | minutes |\n|---|---|---|---:|\n| r1 | A | live | 20 |\n| r2 | A | live | 40 |\n| r3 | B | training | 100 |\n| r4 | B | live | 30 |\n| r5 | B | live | 31 |\n\n```python\ndef queue_summary(requests):\n    work = requests[requests['status'] != 'training'].copy()\n    work['late'] = work['minutes'] > 30\n    return (work.groupby('queue')\n                .agg(n_requests=('request_id', 'count'),\n                     n_late=('late', 'sum'))\n                .sort_index())\n```\n\nYou will ask an agent to extract the filtering and `late` derivation into `prepare_requests(requests)`, leaving `queue_summary` to call the helper and perform only the aggregation and sort. Before the agent touches code, complete the change-request card — one field per part.",
  "parts": [
    {
      "id": "goal",
      "kind": "text",
      "prompt": "**Structural goal / affected function** — what moves where?",
      "key": {
        "model_answer": "Extract the training-row filter and the strict minutes > 30 late derivation from queue_summary into a new prepare_requests(requests); queue_summary keeps only the aggregation and .sort_index()."
      }
    },
    {
      "id": "preserve",
      "kind": "text",
      "prompt": "**Preserve** — what must remain observably identical?",
      "key": {
        "model_answer": "Training-row exclusion; the strict > 30 boundary (r4 at exactly 30 is not late); one row per queue with n_requests and n_late; A-before-B sort order; no mutation of the input frame."
      }
    },
    {
      "id": "non_goals",
      "kind": "text",
      "prompt": "**Non-goals** — what is explicitly out of scope?",
      "min_chars": 10,
      "key": {
        "model_answer": "Formatting and unrelated files."
      }
    },
    {
      "id": "gates",
      "kind": "text",
      "prompt": "**Review gates** — where does the agent stop for you?",
      "min_chars": 10,
      "key": {
        "model_answer": "Plan before code; after approval, a focused diff and reported checks, then stop for review."
      }
    },
    {
      "id": "checks",
      "kind": "text",
      "prompt": "**Checks** — what evidence shows behavior is preserved?",
      "key": {
        "model_answer": "On the printed input, A = (2, 1) and B = (2, 1) before and after the refactor; a boundary case with minutes 30 and 31 marks only 31 late; the input frame equals its pre-call snapshot."
      }
    }
  ],
  "rubric": "Grade the five fields as one change-request card. Across the card these must all be pinned, each in a sensible field: the training-row filter, the strict > 30 boundary, output columns/grain/order (one row per queue, n_requests, n_late, A before B), input non-mutation, a plan-before-code gate, a focused diff, the printed equivalence check (A and B both (2,1)), one boundary regression check (30 vs 31), and an explicit stop for review. Wording varies freely; a property stated in a neighboring field still counts, but a property missing from the whole card loses its point."
}
````

Notes:

- The T encoding: **one `text` part per required card field**, ids named
  after the fields (none collide with reserved names — `checks` and `gates`
  are fine; `key` or `rubric` would hard-fail check 14).
- `non_goals` and `gates` author `min_chars: 10`: the model answers are
  ~30–90 chars, and "Formatting and unrelated files." (30 chars) must be
  committable — the default 40 would reject a fully correct answer.
- The rubric grades the card as a whole (a property in a neighboring field
  still counts) — deliberate, so field boundaries don't punish judgment.

### 6.17 Shape U — `13-Q02` (diff review)

Pacing source (excerpt, Quiz 13 exemplar Q13·1(b)–(c)):

> (b) Trace the diff on the printed inputs … then the exact rows/values
> after the correct merge-and-fill repair. (c) Which parts of the diff are
> supported by the evidence, and may the full diff be accepted as-is?

````json
{
  "source": "13-Q02",
  "route": "B",
  "title": "Review the diff against the request and checks",
  "prompt": "The requested change to `customer_net()`:\n\n- **Goal:** exclude internal test orders from customer net revenue.\n- **Preserve:** keep every customer, including customers with no usable orders; refunds remain negative revenue.\n- **Non-goal:** no dashboard or formatting changes.\n\nPrinted inputs:\n\n| customer_id | region |\n|---|---|\n| C1 | West |\n| C2 | West |\n| C3 | East |\n\n| order_id | customer_id | amount | is_refund | is_test |\n|---|---|---:|---|---|\n| o1 | C1 | 40 | False | False |\n| o2 | C1 | 10 | True | False |\n| o3 | C2 | 30 | False | True |\n| o4 | C2 | 20 | False | False |\n\nThe agent's diff changes the body of `customer_net(customers, orders)` to:\n\n```python\nwork = orders.loc[~orders[\"is_test\"]].copy()\nwork[\"signed_amount\"] = np.where(\n    work[\"is_refund\"], -work[\"amount\"], work[\"amount\"]\n)\ntotals = work.groupby(\"customer_id\", as_index=False).agg(\n    net_revenue=(\"signed_amount\", \"sum\")\n)\nreturn customers.merge(totals, on=\"customer_id\", how=\"inner\")\n```\n\n*(Given: before the diff, the merge was `how=\"left\"` followed by `.fillna({\"net_revenue\": 0})`.)*\n\nChecks report:\n\n```text\nPASS  test_internal_orders_are_excluded\nPASS  test_refunds_reduce_revenue\nFAIL  test_every_customer_is_preserved: expected 3 rows, got 2\n```",
  "parts": [
    {
      "id": "a",
      "kind": "table",
      "prompt": "(a) Trace the diff on the printed inputs: `net_revenue` per customer in its returned frame. Write `absent` if the customer has no row.",
      "columns": [
        {
          "header": "customer_id"
        },
        {
          "header": "`net_revenue` in the diff's output",
          "align": "right"
        }
      ],
      "rows": [
        [
          {
            "text": "C1"
          },
          {
            "blank": "diff_c1"
          }
        ],
        [
          {
            "text": "C2"
          },
          {
            "blank": "diff_c2"
          }
        ],
        [
          {
            "text": "C3"
          },
          {
            "blank": "diff_c3"
          }
        ]
      ],
      "key": {
        "blanks": {
          "diff_c1": "30",
          "diff_c2": "20",
          "diff_c3": [
            "absent",
            "does not appear",
            "n/a"
          ]
        }
      },
      "explanation": "The filter drops o3 (test). C1: 40 − 10 (refund) = 30. C2: 20. C3 has no orders, and the inner merge drops it entirely — this is exactly what the failing check reports."
    },
    {
      "id": "b",
      "kind": "blanks",
      "prompt": "(b) After the correct merge-and-fill repair, the returned values are:",
      "template": "C1 = {{fix_c1}} · C2 = {{fix_c2}} · C3 = {{fix_c3}}",
      "key": {
        "blanks": {
          "fix_c1": "30",
          "fix_c2": "20",
          "fix_c3": "0"
        }
      },
      "explanation": "A left merge keeps C3, and filling missing `net_revenue` with 0 gives C3 = 0; C1 and C2 are unchanged."
    },
    {
      "id": "c",
      "kind": "choice",
      "prompt": "(c) May the full diff be accepted as-is?",
      "options": [
        {
          "id": "acc_yes",
          "text": "Yes — accept the diff as-is"
        },
        {
          "id": "acc_no",
          "text": "No — accept only part of it"
        }
      ],
      "key": {
        "correct": "acc_no",
        "explanations": {
          "acc_yes": "A named acceptance check is failing — `test_every_customer_is_preserved` expected 3 rows and got 2. A diff contradicted by its own evidence cannot be accepted whole.",
          "acc_no": "Correct: the filter and refund logic are supported by passing checks, but the merge change is contradicted by the failing check, so the full diff cannot be accepted as-is."
        }
      }
    },
    {
      "id": "d",
      "kind": "text",
      "prompt": "(d) Which parts of the diff are supported by the evidence, and what exactly must change?",
      "key": {
        "model_answer": "The ~orders[\"is_test\"] filter and the unchanged refund-sign logic are supported by the two passing checks. The merge change is contradicted by the failing check: it must return to how=\"left\" followed by filling missing net_revenue with 0."
      }
    }
  ],
  "rubric": "(a) and (b) are auto-graded traces. Grade (d) against (c): the accepted slice must be tied to the two PASSING checks by name or behavior (test-order exclusion; refund sign), the rejected slice to the FAILING check, and the repair must name both halves — left merge AND fill missing net_revenue with 0. Blaming the groupby or the filter for the row loss is disqualifying for (d)."
}
````

Notes:

- The prompt carries the whole review packet — request card, printed
  inputs, the diff, the check output — as fenced blocks and markdown
  tables; U needs no new machinery.
- The "row disappears" phenomenon is encoded with an instructed sentinel:
  "write `absent` if the customer has no row", accepts
  `["absent", "does not appear", "n/a"]`. Always instruct the sentinel in
  the part prompt when a trace can have missing rows.
- Accept-the-diff? is a `choice` (transformation 2); the reasoning `text`
  is rubric-tied to the passing/failing checks by name.
- One pacing exemplar (Q13·1) legitimately became two authored questions
  (`13-Q01` adjudication, `13-Q02` diff review) — each got its own source.

## 7. Writing markdown inside JSON

Prompts, part prompts, templates, and explanations are markdown carried in
JSON strings. The classic failure modes:

- **Escape correctly.** Newlines are `\n`, embedded double quotes are `\"`,
  backslashes are `\\`. A literal tab is `\t`. Never emit raw control
  characters inside a JSON string.
- **Balance your fences.** Every ``` you open must close *within the same
  string*. An odd fence count is the single most common LLM-in-JSON error
  (a fence swallowed by a truncated string) and the seeder lints for it
  (check 10). Fenced blocks need the newlines: `"```python\ncode\n```"`.
- **Label your fences.** ` ```python ` for code specimens, ` ```text ` for
  observed output/printed results/CSV-ish data. Unlabeled fences render but
  lose highlighting.
- **Given data tables are markdown; interactive tables are `table` parts.**
  A markdown table in a prompt is read-only furniture (input data, observed
  output). Anything the student fills in MUST be a `table` part — markdown
  has no input cells, and the app renders part tables from the structured
  JSON (`columns`/`rows`), which is also what makes per-cell grading and
  reveal marks possible. Never author a markdown table with `____` blanks.
- Inline code (`` `x` ``) for identifiers, values, and expressions in prose
  and option texts — the reveal and normalization both assume it.
- Blockquotes (`> …`) work and are the house style for quoted policies and
  brief-style stems.

## 8. Routes and draws

- **Satisfiability (check 8).** For every draw, the file MUST contain at
  least `count` questions with that route. The seeder refuses otherwise —
  there is no widening fallback at draw time.
- **Coverage.** Every route appearing on any question or draw MUST have a
  `route_labels` entry.
- **≥ 2 per route.** Routes with a single question generate a warning:
  every student sees the same item with no variety. Author at least two
  questions per route; more is better (everything beyond the expected
  sample quizzes serves as extra practice).
- **There are no practice-only routes.** Every labeled route rotates into
  sample quizzes — and therefore into the homework set — regardless of its
  draw count. A `{ "route": "X", "count": 0 }` entry is still legal and
  still worth declaring — don't just omit the route — so the stale-content
  tripwire (check 13) can tell "declared, zero draw pressure" from
  "leftover content whose draw was removed". It no longer keeps route X
  out of the graded set.
- Draw counts are per-route; the sum of counts is the size of **one sample
  quiz** (the app's per-sample size S). The homework/participation target
  is R = min(S × expected samples, pool size) — a runtime setting the
  instructor controls in the app, not something you author.
- **Balance routes for rotation coverage, not draw proportions.** The
  dealer serves one question per route per pass, so draw counts no longer
  weight the graded set: a thin route exhausts early and later samples
  over-represent the deep routes. Aim for comparable question counts
  across routes you want evenly represented.
- You do not control question order within the quiz (the app rotates
  across routes and shuffles within each route).

## 9. AI-graded parts

**`model_answer` (required for every `text`/`code` part)** — the reference
answer. It is shown to students in the reveal *and* anchors the grader, so
it MUST be: actually correct (run your code; check your arithmetic),
complete enough to grade against, and written as an answer, not as
commentary about the answer. For property-graded parts (decompositions,
constructed inputs) it is one *exemplary* correct answer; the rubric then
tells the grader which properties any different-but-correct answer must
satisfy.

**Rubric authoring.** One rubric per question, covering all its open parts.
The grader sees: question prompt, part prompts, model answers, rubric, and
the student's answers to **all** parts — auto parts included, with
correctness. Therefore:

- Reference the auto parts explicitly: "grade (b) against the verdict
  selected in (a)"; "if (b) disagrees with a correct (a), point at the
  first divergent row." A justification is ungradable without its verdict —
  that pairing is the rubric's job.
- State disqualifiers and partial-credit rules concretely ("naming the
  right steps with the mechanisms swapped earns no credit"; "a vague
  'boundary is wrong' without the input earns half").
- For property-graded parts, enumerate the checkable properties and say a
  different correct answer passes ("never by component count").
- The grader returns markdown feedback only, no numeric grade — write
  rubrics about what to *say*, not points to award.

**`min_chars` — author it low for short parts.** It is a hard commit gate:
below it, the student cannot submit. The default **40** is calibrated for
open specs and multi-sentence answers. For one-line justification parts
("in one line…", "one sentence…", verdict evidence), author **1–10** — a
legitimate answer like `contacted` (9 chars) or `v=3 fails the filter` must
be committable. When converting bank items whose answers can be short,
check the model answer's length against your `min_chars`; if the *model
answer itself* couldn't commit, the value is wrong. The same applies to
`code` parts whose correct answer is tiny (a two-line discriminating
input: `min_chars: 10`).

**`code` starter/inputs contract.** Both fields are student-facing copy
*and* seed-time-validated Python (check 9 runs `ast.parse` on each):

- **They must parse.** Placeholder bodies are `...` (Ellipsis) — never a
  bare comment under a `for`/`def` (IndentationError), never `___`
  (SyntaxError). A blank to fill inside otherwise-real code is `...` too.
- **Self-contained and runnable in spirit:** every name the snippet uses is
  defined in it or imported in it (`import pandas as pd` on line 1 if the
  starter mentions `pd`). The student pastes nothing else.
- `starter` is what the editor opens with — the scaffold you want them to
  keep. `inputs` is the harness/sample calls shown alongside — the calls
  the prompt and rubric refer to. Keep them consistent with the prompt's
  named calls.
- The editor blocks paste; students type. Keep starters short.

## 10. How your file is validated

The seeder runs **schema validation first** (`data/quiz.schema.json`,
JSON Schema draft 2020-12 — wrong types, missing required fields, unknown
properties, malformed ids/sources all fail here with standard jsonschema
errors), then **14 semantic checks**. Errors abort the seed; warnings print
and continue. The exact messages, so you can pre-run the checklist against
your own file:

1. **Id uniqueness.** Part ids unique per question; blank ids unique per
   part (per-part scope — two parts may both own a blank `b1`).
   `ERROR 01-Q06: duplicate part id "a"` ·
   `ERROR 01-Q04 part "a": duplicate blank id "a_val"`
2. **Key ↔ blank matching, both directions + placeholder lint.** Every key
   entry names an existing blank; every blank/`{{placeholder}}` has a key
   entry; placeholder syntax is exact.
   `ERROR 01-Q04 part "a": key entry "a_vall" matches no blank` ·
   `ERROR 01-Q08 part "b": placeholder "{{r6}}" has no key entry` ·
   `ERROR 01-Q08 part "b": malformed placeholder "{{ r5 }}" — write
   "{{r5}}" (double braces, no spaces)`
3. **Table geometry.** Every row has exactly `columns.length` cells.
   `ERROR 01-Q04 part "a": row 3 has 2 cells, expected 3`
4. **Choice/multi_select keys.** `correct` ∈ options; `explanations`
   present with full option coverage; multi_select `correct` a non-empty
   subset; `select_count` non-null ⇒ equal to `len(correct)` (otherwise a
   fully-correct answer could be uncommittable).
   `ERROR 01-Q06 part "a": key.correct "opt_e" is not an option id` ·
   `ERROR 01-Q06 part "a": explanations missing for option(s): opt_c,
   opt_d` ·
   `ERROR 01-Q05 part "a": select_count 3 != len(key.correct) 2`
5. **Pool discipline.** With a `pool`, each blank's accept is a single
   string exactly equal to a pool entry; distractor warning.
   `ERROR 01-Q11 part "a": blank "p_ret" is pool-matched — accept must be a
   single string equal to one pool entry (got a list)` ·
   `ERROR 01-Q11 part "a": accept "7" for blank "p_ret" is not a pool
   entry` ·
   `WARN 01-Q11 part "a": pool size equals blank count — no distractors`
6. **Accept hygiene.** No empty accepts; numeric trailing-zero lint.
   `ERROR 01-Q04 part "a": empty accept for blank "a_val"` ·
   `WARN 01-Q04 part "a": accept "4.5" parses as a number but the
   trailing-zero variant "4.50" is not listed`
7. **Rubric ↔ open parts; title present; spoiler heuristic.**
   `ERROR 04-Q22: question has text/code parts but rubric is null` ·
   `ERROR 01-Q04: question has no text/code parts but rubric is set —
   rubric must be null` ·
   `ERROR 01-Q04: title missing or empty` ·
   `WARN 05-Q13: title "Wrong boundary operator" looks like a spoiler
   (matched: "Wrong boundary")`
8. **Draw satisfiability; route labels; variety.**
   `ERROR quiz-01.json: route "B" draws 3 but only 2 questions carry route
   "B"` ·
   `ERROR quiz-01.json: route "C" appears on questions but is missing from
   route_labels` ·
   `WARN quiz-01.json: route "F" has only 1 question — practice needs >= 2`
9. **Code snippets parse.** `ast.parse` on every `starter` and `inputs`.
   `ERROR 05-Q18 part "a": starter is not valid Python: IndentationError:
   expected an indented block after 'for' statement on line 4`
10. **Markdown fence lint.** Balanced ``` count in `prompt` and every part
    `prompt`.
    `ERROR 01-Q01: prompt has an odd number of code fences — a fence is
    unclosed`
11. **Source discipline.** Unique per file; prefix matches `quiz_number`.
    `ERROR quiz-01.json: duplicate source "01-Q04"` ·
    `ERROR quiz-01.json: source "02-Q04" does not match quiz_number 1`
12. **Reserved-key residue** (post-split integrity — normally only fires on
    seeder bugs, but authoring keys outside `key` can trigger it).
    `ERROR 01-Q04: reserved key "correct" remains in split parts — refusing
    to seed`
13. **Stale-route tripwire** (against the live DB, warning only).
    `WARN quiz-01.json: DB has questions with route "MCQ" not present in
    this file's draws — stale content?`
14. **Reserved id names.** Part, blank, and option ids MUST NOT be any of:
    `key`, `correct`, `blanks`, `model_answer`, `accept`, `explanation`,
    `explanations`, `answer_key`, `rubric`. (Your ids become map keys in
    stored answers; a collision validates cleanly and then trips the app's
    answer-key leak guards at serve time.)
    `ERROR 01-Q06 part "a": id "correct" collides with a reserved
    answer-key name`

## 11. Common failure modes — the do-not list

Each of these is a mistake LLM authors actually make. Scan your file against
all of them before delivery.

1. **Do not invent fields or kinds.** No `difficulty`, `topic`, `points`,
   `hint`, `type`, no seventh `kind`. `additionalProperties: false`
   everywhere — any stray key fails the schema.
2. **Do not put answers anywhere except `key`.** Not at question level, not
   in a part's config, not restated in a given table cell (the unlintable
   hard rule — section 3.3), not "for context" in the prompt.
3. **Do not skimp on `explanations`.** Full coverage per option, every
   option, specific to that option. "Not the answer — see the correct
   choice" is converter-stub quality; authored content must explain the
   actual mistake.
4. **Do not write placeholders loosely.** `{{b1}}` only. `{{ b1 }}`,
   `{b1}`, `{{B1}` all fail check 2.
5. **Do not unbalance fences.** Count your ``` per string; odd = broken.
   Truncated strings that swallow a closing fence are the classic failure.
6. **Do not give pool blanks alternates** — single exact pool string, or
   the unused-pool reveal breaks (check 5).
7. **Do not author empty accepts,** and do not forget trailing-zero decimal
   alternates (`["4.5", "4.50"]`).
8. **Do not case-fold or quote-strip globally.** No `ci` on `True`/`False`/
   `None`/type names — casing and quoting are course content. Opt in
   per-accept only where they are genuinely not the point.
9. **Do not forget quoted/unquoted alternates** for string-word answers
   (`filled` vs `'filled'`) — list them or set `strip_quotes` (section 4).
10. **Do not mismatch `select_count`** and `len(correct)` (check 4), and do
    not use `multi_select` for a single-answer question.
11. **Do not attach a rubric to an auto-only question, or omit it from a
    question with any text/code part** (check 7). Do not address students
    in the rubric — it is grader-facing.
12. **Do not ship spoiler titles** — bank catalog labels ("Wrong boundary
    operator", "…(No)") must be re-titled (section 2).
13. **Do not use reserved words as ids** (check 14): `key`, `correct`,
    `blanks`, `model_answer`, `accept`, `explanation`, `explanations`,
    `answer_key`, `rubric`.
14. **Do not author unparseable starters** — `...` bodies, never bare
    comments or `___` (check 9); include imports the snippet needs.
15. **Do not encode fill-ins as markdown tables** with underscores — use
    `table` parts (section 7).
16. **Do not leak survival in transformation-1 tables** — candidate rows in
    neutral order, `does not appear` in the pool, distractors present
    (section 5). A table listing only the surviving groups gives the game
    away.
17. **Do not leave default `min_chars` on one-line parts** — a correct
    9-character answer must commit (section 9). Check every model answer's
    length against its part's gate.
18. **Do not renumber revised questions** — same `source`, forever
    (section 2). Do not emit duplicate sources.
19. **Do not exceed the draw supply** — every `draws` count must be
    satisfiable by that route's question count (check 8), and every route
    needs its label.
20. **Do not write "as discussed above" prose** — each question renders
    standalone, in shuffled order, next to other questions. No
    cross-question references.

## 12. Appendix — machine contract and glossary

### The machine contract

**`data/quiz.schema.json`** (JSON Schema draft 2020-12, in this repo) is the
authoritative structural contract — validate your file against it before
delivery (`python -m jsonschema`, or any 2020-12 validator). It is not
inlined here; the summary below covers the required surface, but on any
disagreement the schema file wins.

Envelope (all seven required): `slug` (`quiz-NN`), `quiz_number` (int),
`label`, `description`, `draws` (`[{route, count}]`), `route_labels`
(`{route: label}`), `questions` (non-empty array).

Question: required `source`, `route`, `title`, `prompt`, `parts`,
`rubric` (string or null); optional `explanation`.

Per-kind field summary (**bold** = required; every part also has **id**,
**kind**, optional `prompt`, optional `explanation`):

| kind | config fields | key fields |
|---|---|---|
| `choice` | **options** `[{id, text}]` (≥2) | **correct** (option id) · **explanations** (full coverage) |
| `multi_select` | **options** (≥2) · **select_count** (int or null) | **correct** (id array) · **explanations** (full coverage) |
| `table` | **columns** `[{header, align?}]` · **rows** `[[{text}\|{blank}]]` · `pool?` | **blanks** `{blankId: Accept}` |
| `blanks` | **template** (`{{id}}` placeholders) · `language?` | **blanks** `{blankId: Accept}` |
| `text` | `min_chars?` (default 40) | **model_answer** |
| `code` | `starter?` · `inputs?` · `min_chars?` (default 40) | **model_answer** |

Accept = `"string"` · `["alt1", "alt2"]` ·
`{ "equals": [...], "ci"?: bool, "strip_quotes"?: bool }`.

### Glossary

- **accept** — the set of strings graded correct for one blank, compared
  post-normalization (section 4).
- **auto part** — `choice` / `multi_select` / `table` / `blanks`; graded
  server-side at commit, instantly.
- **blank** — one fillable slot: a `{blank}` table cell or a `{{id}}`
  template placeholder; graded per-cell.
- **candidate-key table** — the transformation-1 encoding: one row per
  possible group key, pool with `does not appear` (section 5).
- **commit** — the student's one-shot submission of a question's answers;
  triggers auto-grading and unlocks the reveal.
- **commit gate** — per-part minimum for a commit: selection made, ≥1 cell
  filled (soft), or `min_chars` reached (hard, text/code).
- **draw** — `{route, count}`: a route's share of ONE sample quiz's size
  (Σ counts = the per-sample size); consumed by the seeder's satisfiability
  check, not by runtime selection — every labeled route rotates into
  sample quizzes.
- **envelope** — the file's top level: slug, numbering, labels, draws,
  questions.
- **grader** — the AI that evaluates text/code parts asynchronously, using
  model answers + rubric + all parts' answers; returns markdown feedback.
- **key** — a part's answer material (`correct`/`blanks`/`model_answer` +
  explanations); authored inline, stored reveal-only.
- **model answer** — the reference answer for an open part; shown in the
  reveal, anchors the grader.
- **open part** — `text` / `code`; AI-graded.
- **part** — one interaction (one of the six kinds) within a question; the
  unit of answering and grading.
- **pool** — a part-wide option list turning every blank cell of a table
  into a dropdown; enables matching/adjudication and the unused-pool
  reveal.
- **practice-more** — past the expected sample quizzes, remaining bank
  questions keep being served as extra sample quizzes; ALL bank content is
  student-facing.
- **prompt** — student-visible markdown stem (question level) or
  instruction (part level).
- **reveal** — the post-commit view: per-cell marks, expected values,
  explanations, model answers, AI feedback.
- **route** — the bank's Route/Group letter; the selection stratum and
  display grouping.
- **rubric** — question-level grader instructions; never student-visible.
- **source** — the question's permanent bank id (`NN-QNN`); revision
  happens under the same source.
- **title** — spoiler-free student-facing heading.
