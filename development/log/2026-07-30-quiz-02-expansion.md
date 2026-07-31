# 2026-07-30 — Quiz 2 bank cutover: `quiz-02.json` authored (53 questions, 12 slot-groups)

Deliverable: `course_contents/modules/02-trace/quiz-02.json` — a complete
sample-ladder bank replacing the 32-line scaffold that sat there. Validated
`--dry-run` in place. **Not copied to `dso576-apps/data/`, not seeded, not
committed** — the copy, the live seed and the OPERATIONS §2b weld are Peng's.

---

## 1. Blockers and flags

**Blockers: none.** Every instruction in the brief was executable as written.

**Flags for Peng (six, none blocking):**

1. **`02-Q12` (migrated) has a mild numeric coincidence.** K3's `stock_value`
   is `12 * 1 = 12`, and `12` is also K3's printed `price`. A student who
   copies a number from the row has a 1-in-2 chance of landing on the answer.
   The item is a *finalized sample*, so I did not alter its data (migration
   rule: migrated items keep their content). If you want it tightened, change
   K3's stock from `1` to `3` in both the samples doc and the bank — the answer
   becomes 36 and nothing else in the item moves. Every other prompt-leak
   screen hit is inherent to its family (a successive-`if` item's return values
   are literals in the function; a composition item's types are in the
   signatures; a snapshot item's unchanged copy holds the values the code
   built it with) — the skill is knowing *which* literal, not reading one.
2. **Route G's boundary item `02-Q26` and the printed quiz v2 share a
   mechanism** (policy says "at least", code says `>`). Data and domain differ
   (grant scores vs invoice amounts) but the diagnosis sentence is the same.
   Intended — v2 was built from this sample — noted so it is a decision, not a
   surprise.
3. **The bank has no `code` parts.** M2 does not ask students to *write*
   pandas (writing starts M5), so the samples' and the pacing's Q2 space is
   entirely read/trace/judge. The format-exploration items that construct data
   (FE-01, FE-10, FE-12) would need a written-code or free-typed answer; their
   backward-inference *intent* is covered instead by `02-Q07`, `02-Q53`
   (recover the hidden comparison) and `02-Q02`. If you want a genuine
   fill-in-the-code shape in the pool, the spec's `blanks` +
   `language: "python"` encoding supports it and I can add two items.
4. **The pacing doc's Module 2 section is unchanged by this work but its Quiz 2
   "Possible directions" list now under-describes the bank** — it does not
   mention copy-independence-across-steps or the object-kind grid, both of
   which the handout teaches and the bank tests. A one-line pacing sync would
   keep the two aligned.
5. **The apps-side `data/quiz-02.json` is a live legacy hybrid, and four of my
   source ids already exist in it.** That file (untouched by me) is
   *"Quiz 2 — Mutability, Aliasing & Common Python Gotchas"*: 70 questions —
   56 `R1-*`, 10 `MCQ-*`, and **four real bank items already carrying
   `02-Q09`, `02-Q12`, `02-Q15`, `02-Q20`** on routes `B`/`C`/`E`/`F`, with
   different content from mine (e.g. its `02-Q15` is a `table` + `text`; mine
   is `table` + `choice` + `blanks`). `--replace-bank` retires all 70 rows, so
   this is the sanctioned path — but note that those four ids are being
   **revised in place** rather than created, so any committed student answers
   against them are re-graded on seed. If Quiz 2 has never been attempted (it
   should not have been — the module ships this term), that is a non-event;
   confirm before seeding.
6. **`02-Q13` is the heaviest single item** (13 cells: nine values plus a 2×2
   Yes/No grid). Still calculator-free single digits; if timing trials show
   slot 05 running long, drop its `working['v']` row.

---

## 2. Route → skill map, negative scope, misconception inventory

### 2.1 Slot-group → skill (12 slot-groups; each family appears in two
difficulty bands, and the dealer's sample *k* = slots 2k−1 / 2k)

| Slot | Family / band | Skill it samples |
|---|---|---|
| 01 | Filter + sort · mid | Trace a one- or two-step pipeline (mask, derived column, sort) to the exact surviving rows **and their order**. |
| 02 | Successive `if` · mid | Read a small business function for its exact returns, boundary included, and say which call a reordering changes. |
| 03 | Grain / population / object kind · mid | Name the population and the grain after an operation; say what object an expression produces. |
| 04 | Type-hinted composition · mid | Use each inner return type to pick the fitting outer parameter; reduce the compatible call to exact value and type. |
| 05 | Source vs independent copy · mid | Say which object each edit reaches after `.copy()`. |
| 06 | A flaw reaches a number · mid | Say which printed figure a data flaw reaches and what the corrected figure is. |
| 07 | Step order / missing values / backward · hard | Unpack a chain into named steps; trace a comparison against `NaN`; recover a mask or comparison from the output. |
| 08 | Successive `if` · hard | Checks that accumulate, reset, cap a running value, or are written as early `return`s. |
| 09 | Counting idioms + object kinds · hard | `mask.sum()` ↔ `len(df[mask])`, `.notna()`/`.isna()`, `float(...)` reductions, Series vs DataFrame vs one number. |
| 10 | Composition boundaries · hard | Diagnose the boundary that does not fit; argument evaluation order; what an annotation does **not** do. |
| 11 | Copy independence across steps · hard | Snapshots, sibling copies, where `.copy()` sits in the sequence, claims about shared state. |
| 12 | A flaw reaches a number · hard | Two candidate flaws where only one is real; reports that need no correction. |

Pairing check (mirrors quiz-01's logic — one table/trace-flavoured question
plus one function/composition/judgment-flavoured question per sample):
sample 1 = 01+02 (pipeline trace + successive `if`) — **the printed quiz's own
shape**; 2 = 03+04; 3 = 05+06; 4 = 07+08; 5 = 09+10; 6 = 11+12.

### 2.2 Negative scope (hard filters — taught vocabulary is necessary, not sufficient)

From `course_pacing.md` §Module 2, the final `02-handout.md` taught set, and
the samples doc's own sweep:

- **No `groupby`** (deferred to M4), and therefore no `.agg`, `nlargest`,
  `sort_index`, or grouped-Series output shapes.
- **No `value_counts`** — it is the module's deliberately *unfamiliar* snippet
  (`unfamiliar_snippet.py`); putting it in a quiz item would spoil the tutor
  exercise.
- **No `.loc` / `.iloc` / `.head`** as required knowledge; **no `merge`**,
  **no `drop_duplicates`**, **no `fillna`**, **no `pivot`**, **no `apply` /
  `lambda`**, **no numpy**. (Route G's corrections are reasoned, never coded:
  no item asks a student to *write* a de-duplication.)
- **No `pull` / `push` / repo-state content** (S13; that is Quiz 1 territory).
- **No `bool()` of a multi-element Series** — it raises, and the raise is not
  taught. `02-Q48` deliberately omits the `bool(...)` wrapper so the honest
  answer is "a Series of True/False", exactly as the handout's 2.4 table says.
- **Never the module's own domain** — no tickets, venues, gate scans, Marquee,
  `scan_id`, `ticket_type`, or the $1195/$1151/$44 numbers.
- Calculator-free throughout: integer aggregates and one clean float per item
  (`4.0`, `20.0`, `200.0`, `-2.0`, `2.5`); no repeating decimals.

Machine check (all 53 questions, student text **and** reveal text): zero hits
for `groupby`, `value_counts`, `.loc[`, `.iloc`, `.head(`, `merge(`,
`drop_duplicates`, `nlargest`, `.agg(`, `.apply(`, `pivot`, `fillna`,
`lambda`, `np.`, `numpy`, `git `, `push`, `pull`.

### 2.3 Misconception inventory (derived from the taught contrasts, not invented)

| # | Misconception | Taught contrast it inverts |
|---|---|---|
| M1 | A sort removes rows / changes the population | 2.1 operation table: `sort_values` = same rows, new order |
| M2 | A derived column is computed only for the surviving rows | 2.1: derive runs per row on the object it is written against |
| M3 | Strict vs inclusive boundary (`>` vs `>=`, `<` vs `<=`) | 2.3 predict table; the `40` presale row |
| M4 | `&` vs `\|` (both vs either) | S4 combined condition |
| M5 | `sort_values` defaults to descending | 2.1 / S4 sort |
| M6 | The largest value must survive the filter | 2.3 exact-value trace |
| M7 | Successive `if`s behave like `elif` (only the first fires) | 2.5, stated in the handout |
| M8 | A later assignment adds rather than replaces | 2.5 `late_fee` / `gate_fee` drills |
| M9 | Reordering checks is cosmetic | 2.5 "check order is part of the behavior" |
| M10 | A check that reads a running value can sit anywhere | 2.5 (the cap case) |
| M11 | An early `return` behaves like a successive `if` | 2.5's stated contrast |
| M12 | Filtering *on* a column changes the grain | S3 grain; 2.1 "grain unchanged" |
| M13 | An empty result changes the grain / becomes `None` | 2.1 ladder's last rung (0 rows, still a DataFrame) |
| M14 | A derived column changes the row count | 2.1 "+1 column, grain unchanged" |
| M15 | `len(df[mask])` and `mask.sum()` can disagree | S4 boolean sum + `len(df)` |
| M16 | A comparison with `NaN` passes / counts as high | S4 missing-value rule |
| M17 | Single vs double brackets both give a Series | 2.1: `df[["a"]]` is a DataFrame |
| M18 | A type hint converts the returned value | 2.4 "CAUTION — the annotation does not convert" |
| M19 | A Series fits a `float` parameter | 2.4 "NO — a Series of bools, not one answer" |
| M20 | Argument evaluation order does not matter | M1 grammar (left-to-right), reused here |
| M21 | Two column-selecting functions can be chained | 2.4 boundary table |
| M22 | A copy tracks its source (or vice versa) | S4 independent copy |
| M23 | Independence runs only copy → source | 2.3 `trace_copy.py` |
| M24 | A copy taken later is the same as one taken earlier | S4 (`.copy()` is a snapshot) |
| M25 | A filtered copy loses its derived columns | S4 filter = same columns, fewer rows |
| M26 | A repeated *value* is a duplicate *record* | Route G design note; the $44 reveal |
| M27 | Every reported number is wrong (the skeptic is always right) | Standing constraint: "do not reward 'always choose the skeptic'" |
| M28 | A flaw reaches every printed figure | The $44 reveal (which figure moves, and by how much) |
| M29 | The sum was taken from the object you assume | 2.2 skim: which object each line reads |

---

## 3. Spec read-receipt, snapshot, numbering, verification tier

**Part kinds (from memory of my own read of `QUIZ_BANK_SPEC.md` §3):** exactly
six — `blanks`, `choice`, `code`, `multi_select`, `table`, `text`. No seventh
kind, no per-kind extra fields, `additionalProperties: false` everywhere.

**The 14 semantic checks, one line each:**

1. Id uniqueness — part ids unique per question, blank ids unique per part.
2. Key ↔ blank matching both directions, plus `{{placeholder}}` syntax lint.
3. Table geometry — every row has exactly `columns.length` cells.
4. Choice/multi_select keys — `correct` ∈ options, `explanations` full
   coverage, `select_count` = `len(correct)`.
5. Pool discipline — each pooled accept is a single string equal to a pool
   entry; warn when pool size equals blank count.
6. Accept hygiene — no empty accepts; numeric trailing-zero lint.
7. Rubric ↔ open parts (required iff any `text`/`code` part), title present,
   spoiler-title heuristic.
8. Draw satisfiability, `route_labels` coverage, ≥2 questions per route.
9. `ast.parse` on every `starter` and `inputs`.
10. Balanced ``` fences in `prompt` and part prompts.
11. Source discipline — unique per file, prefix matches `quiz_number`.
12. Reserved-key residue after the config/key split.
13. Stale-route tripwire against the live DB (warning only).
14. Reserved id names (`key`, `correct`, `blanks`, `model_answer`, `accept`,
    `explanation`, `explanations`, `answer_key`, `rubric`) forbidden as part,
    blank, or option ids.

**Samples snapshot:** `02-quiz-samples.md` at **commit `5a23bcd`** ("Quiz 2
samples: finality designation for bank expansion"), header `Status: final for
bank expansion` (2026-07-30). Routes A–G, items 02-Q01…02-Q27. The
`## Format exploration` section (FE-01…FE-17 minus FE-05/FE-13) was read as an
idea source and as a novelty nearest-neighbour set only — never as a
difficulty anchor and never as a numbering input.

**Starting source number:** highest existing `02-Q` id across the samples doc
and the (scaffold) JSON is **Q27**, so new questions start at **`02-Q28`** and
run to **`02-Q53`** with no gaps and no gap-filling. All two-digit.

**Verification tier reached:** highest — the seeder itself, run in place:

```
cd /Users/pengshi/Repos/dso576-apps/scripts && uv run python seed_questions.py \
  --dry-run --module quiz-02 --data-dir /Users/pengshi/Repos/dso576-course-contents/modules/02-trace
[quiz-02] validation OK: 53 questions, 12 route(s), required_count=2.
dry-run: validation OK — no DB writes.
```

Zero errors **and zero warnings**. Plus an independent execution harness and a
JSON-only reverse pass (§7).

---

## 4. Slot manifest and deviations

Authored before drafting; revised twice (logged below). "Mig" = migrated
sample (keeps its `02-Qnn` id, skips the novelty audit); "New" = authored here.

| Slot | Items | Mig | New | Direction classes | Domains (load-bearing) or neutral |
|---|---|---|---|---|---|
| 01 | 5 | Q01, Q04, Q11 | Q28, Q29 | forward trace ×5 | commerce, supply chain, **transit**, neutral ×2 |
| 02 | 5 | Q15, Q16 | Q40, Q41, Q42 | forward trace + counterfactual ×5 | logistics, education, **city services**, **insurance**, **agriculture** |
| 03 | 4 | Q05, Q10, Q12 | Q30 | forward trace ×4 | healthcare, services, commerce, **hospitality** |
| 04 | 4 | Q19, Q20 | Q46, Q47 | forward reduce ×3, selection ×1 | neutral ×4 |
| 05 | 4 | Q13, Q14 | Q34, Q35 | forward state trace ×4 | neutral ×4 |
| 06 | 4 | Q24, Q26 | Q49, Q50 | adjudication ×4 | accounts receivable, grant review, **public library**, **vehicle hire** |
| 07 | 6 | Q02, Q03, Q06, Q07, Q08 | Q53 | forward ×3, backward ×2, adjudication ×1 | manufacturing, government inspections, supply chain, commerce, neutral, **plant nursery** |
| 08 | 5 | Q17, Q18 | Q43, Q44, Q45 | counterfactual ×3, comparison ×1, forward ×1 | manufacturing, healthcare, **sports analytics**, **real estate**, **retail** |
| 09 | 4 | Q09 | Q31, Q32, Q33 | forward ×3, adjudication ×1 | marketing, **energy**, **nonprofit/food bank**, **media/streaming** |
| 10 | 4 | Q21, Q22, Q23 | Q48 | diagnosis ×2, forward ×2 | neutral ×4 |
| 11 | 4 | — | Q36, Q37, Q38, Q39 | forward ×2, comparison ×1, adjudication ×1 | neutral ×4 |
| 12 | 4 | Q25, Q27 | Q51, Q52 | adjudication ×4 | expense reporting, field service, **brewery logistics**, **veterinary practice** |

**Totals: 53 questions — 27 migrated + 26 new (`02-Q28` … `02-Q53`).**
Every slot has ≥4 interchangeable same-difficulty items (min 4, max 6).

**Deviations from the first manifest, and why:**

- *Planned 52, shipped 53.* `02-Q53` was added late to slot 07 after the
  coverage matrix showed backward inference resting on a single migrated item
  (`02-Q07`). It is the spec's mandated transformation 4 (recover the hidden
  comparison → `choice` + closed-trace `blanks`).
- *`02-Q42` moved from "one call changes" to "select every call that changes"*
  (a `multi_select`) once execution showed **two** of its three calls change
  under the swap. Manufacturing a third, unchanging call would have been
  contrived; the honest shape is better and breaks the "exactly one changes"
  habit the other four slot-02 items would otherwise teach.
- *`02-Q13`'s (b) became a 2×2 `Yes`/`No` grid* instead of a True/False
  `choice`. Two reasons: the Yes/No choice was a third consecutive
  correct-answer-in-position-2 inside slot 05, and the grid also tests that
  **both** objects keep their original `u` column.
- *Slot 05 and 11 are entirely neutral-identifier.* The samples' own naming
  discipline says copy-state items test object state, not business meaning; a
  domain costume there would be exactly the "neutral trace in an industry
  wrapper" the brief forbids.
- *No item uses the transformation-1 candidate-key/`does not appear` pool for a
  grouped Series* — there is no `groupby` in M2. The same anti-leak device is
  used in its natural M2 form: a **position** column over every candidate row
  with `does not appear` in the pool, so "which rows survive" and "in what
  order" both stay live and auto-gradable (8 items).

---

## 5. Coverage matrix

Sub-skill × direction class, with the items that carry each cell.

| Sub-skill | Forward trace | Backward / recovery | Comparison / counterfactual | Adjudication |
|---|---|---|---|---|
| Row filter, incl. boundary | Q01 Q04 Q11 Q28 Q29 Q03 Q53 | Q07 Q53 | Q29(c) | Q26 Q52 |
| Derived column | Q01 Q03 Q12 Q26 Q30 Q36 Q38 | — | — | Q26 |
| Sort | Q01 Q11 Q28 Q02 Q06 | — | Q08 | — |
| Chain unpacking / step order | Q02 Q06 | Q02 | Q08 | Q49 |
| Missing values (`NaN`, `notna`) | Q03 Q33 Q25 | — | — | Q25 Q51 |
| Grain & population | Q05 Q10 Q30 Q02 | — | — | — |
| Object kind (Series/DataFrame/number) | Q12 Q31 Q10 Q48 | — | — | — |
| Counting idioms (`len`, boolean sum) | Q09 Q32 Q33 Q30 Q38 | — | Q09(c) | Q32 |
| `.copy()` independence | Q13 Q14 Q34 Q35 Q36 Q38 | — | Q37 | Q39 |
| Successive `if` returns | Q15–Q18 Q40–Q45 | — | Q15–Q18 Q40–Q45 | — |
| `if` vs early `return` | Q44 | — | Q44 | — |
| Type-hinted composition | Q19 Q46 Q22 Q47 | — | — | — |
| Interface mismatch / annotation | Q23 Q48 | Q21 | Q20 Q47 Q48 | — |
| A flaw reaches a figure | — | — | Q50 | Q24 Q25 Q26 Q27 Q49 Q50 Q51 Q52 |

Domains used exactly once each (load-bearing items only; the 20 neutral-name
items carry no domain): commerce, supply chain, transit, logistics, education,
city services, insurance, agriculture, healthcare, services, hospitality,
accounts receivable, grant review, public library, vehicle hire, manufacturing,
government inspections, plant nursery, sports analytics, real estate, retail,
marketing, energy, nonprofit food bank, media/streaming, expense reporting,
field service, brewery logistics, veterinary practice. **No entity name appears
in more than one question** (machine-checked, §8).

---

## 6. Novelty audit — one line per NEW question

Format: id · slot · skill binding (the pacing/handout line it answers to) ·
direction · domain · trap (inventory #) · catalog label · nearest sample or FE
item and why this is not derivative · derived answer.

- **02-Q28** · 01 · "trace a derive → filter → sort chain to the exact rows in
  order" (handout Quiz 2 block) · forward · transit · M3 + M5 · *Inclusive
  boundary plus a default ascending sort* · nearest 02-Q11 (filter+sort), but
  Q11 sorts descending with an explicit `ascending=False` and its boundary row
  is the top row; here the sort direction is **defaulted** and the boundary row
  is the *first* row of the result, which is the discriminating fact part (b)
  asks about · B2→1, B4→2, B3→3; B1, B5 absent.
- **02-Q29** · 01 · "combined `&`/`|` conditions" (S4) · forward + counterfactual
  · neutral · M4 · *An `&` mask, then the same data under `|`* · nearest 02-Q04
  (an `|` mask), inverted: Q04 asks which rows survive `|`; here the traced
  mask is `&` and part (c) makes the student *re-evaluate* the other connective
  rather than recall it · mask T,F,T,F,F; result R3 then R1; `|` gives 4 rows.
- **02-Q30** · 03 · "state the grain and row count after a filter" (handout) ·
  forward · hospitality · M14 + M12 · *A derived column adds a column, not a
  row* · nearest 02-Q05 (population + grain after `&`), different question: Q05
  asks *which rows*, this asks the **shape** (rows, columns, then rows again)
  so the derived-column step has to be accounted for explicitly · 5 rows, 4
  columns, 3 kept rows.
- **02-Q31** · 09 · "say whether an expression produces a Series, a DataFrame,
  or one number" (handout Quiz 2 block) · forward · energy · M17 + M15 ·
  *Five expressions, three object kinds* · nearest FE-14 (four-way kind table)
  — deliberately not cloned: FE-14 uses `mean`, a mask sum and a filter over
  `items`; this adds the **double-bracket** column list (the M17 contrast
  FE-14 lacks) and then makes the student produce the two reduced *values*,
  which FE-14 never asks · Series, DataFrame, one number, one number,
  DataFrame; `200.0` and `2`.
- **02-Q32** · 09 · "boolean-sum counting" (S4) · forward + adjudication ·
  nonprofit food bank · M4 + M27 · *Three counts from two masks, one quoted
  claim* · nearest 02-Q09 (boolean sum vs filtered `len`), different target:
  Q09 asks whether two *equivalent* counts agree; here three **different**
  counts are produced and the trap is a sentence that describes the `&` count
  while quoting the single-condition count · 3, 2, 4; claim not supported.
- **02-Q33** · 09 · "a comparison with a missing value does not pass" (S4) ·
  forward · media/streaming · M16 + M15 · *Four counts around one hole* ·
  nearest 02-Q03 (NaN in a filter) — Q03 traces rows *through* the pipeline;
  this one never sorts or derives and instead separates `len`, `notna().sum()`,
  `isna().sum()` and a filtered `len`, then asks why the two absent rows are
  absent **for different reasons** · 4, 3, 1, 2.
- **02-Q34** · 05 · "`working = source.copy()` creates an independent
  DataFrame" (S4) · forward · neutral · M23 · *Both objects edited after the
  copy* · nearest 02-Q13 (copy edited, source read) — here the **source** is
  edited too, and after the copy, so a student who thinks independence runs one
  way writes 10, 4, 16 into the source row · source 6, 3, 9; working 10, 4, 16.
- **02-Q35** · 05 · same binding · forward · neutral · M22 · *Two sibling
  copies from one source* · nearest 02-Q14 (one copy) — the new structure is
  sibling-to-sibling: an edit on `a` must not reach `b`, which no sample or FE
  item tests · source 3, 6; a 13, 16; b 3, 6; only `b` has `w`.
- **02-Q36** · 11 · "identify which object changes" (S4 copy block) · forward ·
  neutral · M24 + M2 · *A snapshot taken before the edits* · nearest FE-16
  (snapshot chain) — FE-16 copies *after* a filter and asks for per-step
  values; here the copy is taken **first**, and the second half tests that the
  later derived column reads the *updated* values (15/25/35, not 10/20/30) ·
  d 15, 25, 35 and flag F, F, True; snap 10, 20, 30 with no `flag`.
- **02-Q37** · 11 · same binding · comparison · neutral · M24 · *The same three
  lines in two orders* · nearest FE-08 (independence both directions) — this is
  a different question: not *whether* independence holds but **when the
  snapshot is taken**, which no sample or FE item isolates · A: 4, 7; B: 8, 14.
- **02-Q38** · 11 · "filter → copy → derived column" (S4) · forward · neutral ·
  M25 · *A filter of a copy inherits its derived column* · nearest 02-Q14
  (filter, copy, derive) — extended by a **second** filter downstream, so the
  live question is whether `top` still carries `v` · 5, 4, 2; `v` on `w` and
  `top` only; top = R3, R5.
- **02-Q39** · 11 · same binding · adjudication · neutral · M22 + M27 · *A
  claim about what a `print` will show* · no sample analogue in Route D; the
  judgment framing (verdict + repair) comes from Route G's shape applied to
  copy state · prints 20; claim incorrect.
- **02-Q40** · 02 · "trace a small function with successive `if` checks and say
  what a reordering changes" (handout) · forward + counterfactual · city
  services · M7 + M9 · *Two duration checks and a weekend flag* · nearest
  02-Q15 (the printed quiz's function) — same recipe, new data, which is
  explicitly the point for a procedural trace slot; boundary value and all
  three returns differ · 4, 14, 20; `permit_fee(12, False)` changes to 9.
- **02-Q41** · 02 · same · insurance · M8 + M9 · *A flag that overwrites with a
  constant* · nearest 02-Q16 (label overwrite) — the flag here sets `0` rather
  than adding, so the reordered call that changes is the **un-flagged** one,
  inverting Q15/Q16's pattern where the flagged call is the interesting one ·
  25, 5, 0; `copay(6, False)` changes to 15.
- **02-Q42** · 02 · same · agriculture · M8 · *A surcharge between the two
  threshold checks* · nearest 02-Q17 (accumulating checks) — the accumulation
  is here too, but it sits **between** two overwriting checks, so the last
  check erases it; two of three calls change under the swap · 2, 11, 15; both
  changed calls return 8.
- **02-Q43** · 08 · same · sports analytics · M9 + M27 · *A reorder that is
  invisible for the calls you were given* · nearest 02-Q17 (answer: nothing
  changes) — Q17's reason is that additions commute; here the reason is that
  the **reset runs last**, and part (c) then makes the student produce a call
  that *does* change · 0, 50, 0; none change; `bonus(20, False)` would.
- **02-Q44** · 08 · "contrast with the same rule written with early `return`s"
  (2.5, verbatim) · comparison · real estate · M11 · *The same rule written two
  ways* · nearest FE-11 (infer the body from I/O) — different axis entirely:
  FE-11 compares two `if` orders, this compares `if`-then-overwrite against
  early `return` · A: hold, hold, standard; B: premium, hold, standard.
- **02-Q45** · 08 · "a later `if` still runs and can overwrite" (2.5) · forward
  + counterfactual · retail · M10 · *A cap that reads the running value* ·
  no sample analogue: every Route E function tests its *parameters*; this last
  check tests `d`, so moving it to the top makes it test `0` · 5, 10, 12; the
  capped call returns 15 when the cap runs first.
- **02-Q46** · 04 · "reduce a type-hinted composition to its value and type at
  each step" (handout) · forward · neutral · M3 + M18 · *A total that lands
  exactly on the cap* · nearest 02-Q19 (mean → `>=`) — a sum rather than a
  mean, and the comparison is `<=` with the value **equal** to the cap, so the
  boundary decides the bool · Series, float, bool; 20.0 and True.
- **02-Q47** · 04 · "use an inner return type to decide whether it fits" (2.4) ·
  selection · neutral · M21 · *A step that hands on a whole table* · nearest
  02-Q20 (pick the valid composition) — Q20's chain is
  DataFrame→Series→float; this one adds a **DataFrame→DataFrame** step, so
  "returns a table" and "returns a column" have to be told apart · `13.0`,
  float.
- **02-Q48** · 10 · "an annotation does not convert" + "a Series is not one
  answer" (2.4 boundary table, both rows) · forward + diagnosis · neutral ·
  M19 + M18 · *A comparison that answers per row* · nearest 02-Q21 (mismatched
  boundary) — Q21 asks *where* the mismatch is; here the mismatched call
  **runs**, and the student has to say what it produces and then pick the call
  that yields a single verdict · a Series False, True, False; the single answer
  comes from `over(total(col(d)), 30.0)`.
- **02-Q49** · 06 · "say which reported number a data flaw reaches" (handout
  Quiz 2 block) · adjudication · public library · M29 · *A total taken from the
  object before the filter* · nearest 02-Q24/Q26 — a third mechanism: nothing
  is duplicated, nothing is unparseable and no boundary is wrong; the sum
  simply reads the **wrong object**, which is 2.2's skim skill · only the total
  is wrong; corrected 20.0.
- **02-Q50** · 06 · same · adjudication · vehicle hire · M28 + M26 · *A real
  duplicate that reaches neither figure* · nearest 02-Q24 (duplicate reaches
  both) — the near-pair, deliberately: same surface, opposite response, because
  the duplicated rental fails the filter · neither figure; 2 and 360.0 stand.
- **02-Q51** · 12 · same · adjudication · brewery logistics · M26 + M16 · *Two
  suspicions, one right* · nearest 02-Q25 (coerced `NaN`) plus 02-Q27 (repeated
  value ≠ duplicate) — the new item forces the two apart *inside one question*:
  the manager is right about the missing delivery and wrong about the repeat ·
  missing-delivery claim only; corrected 5 and 330.0.
- **02-Q52** · 12 · same · adjudication · veterinary practice · M3 + M26 · *A
  boundary that is right and a duplicate that is real* · nearest 02-Q27 (both
  objections fail) — the deliberate near-pair: identical two-objection surface,
  and here **one** objection lands · duplicate only; corrected 3 and 195.0.
- **02-Q53** · 07 · "reverse-trace a filter" (samples Route A) · backward ·
  plant nursery · M3 · *Recover the hidden comparison* · nearest 02-Q07
  (recover the mask) — Q07 chooses among whole masks on different columns; this
  recovers the **comparison operator** on one column from an output whose top
  row is the boundary value, and part (b) is the closed True/False trace the
  spec's transformation 4 prescribes · `>=`; True, False, True, False.

**Cheapest-strategy probe (every new item).** For each I named the cheapest
non-skill strategy and checked it fails:

- *Option elimination* on the slot-06/12 items: blocked because all four "which
  figures" options (only X / only Y / both / neither) are live somewhere in the
  bank — the correct answers are both ×2, only-one ×2, neither ×1, plus three
  claim-adjudication items with a different option set.
- *Identifier translation* ("boardings sounds like it should be big"): blocked
  by giving every trace item a numeric answer that depends on a boundary, not
  on what the column means; the pure-mechanics items use neutral names.
- *Arithmetic diligence*: every item's arithmetic is one-digit or round; the
  difficulty is always which rows/values reach the step, never the sum.
- *Answering from the gloss*: there are no glosses to answer from — every
  construct is taught, so nothing is explained inline.
- *"The skeptic is right"* on Route G: 2 of 8 items have a quoted skeptic who
  is wrong (Q27, Q50) and 2 more have one who is half right (Q51, Q52).
- *"Exactly one call changes" on the reorder items*: broken by Q42 (two change)
  and Q17/Q43 (none of the listed calls change).

---

## 7. Verification transcripts, low-confidence list, rubric discrimination

### 7.1 Forward execution (authoring time)

Six harnesses, all run under `cd /Users/pengshi/Repos/dso576-apps/scripts &&
uv run --with pandas python …` (pandas 3.0.5). Each reconstructs the item's
data/function, runs the pipeline as written, and — for the counterfactual
items — runs the *reordered* or *corrected* version too:

- `exec_b1.py` (slots 01/07): `02-Q01` → `['T4','T3','T2'] [50, 24, 20]`;
  `02-Q11` → `['P3','P2','P4']`; `02-Q04` → mask
  `[True, True, True, False]`; `02-Q28` → `['B2','B4','B3'] [20, 25, 34]`
  and "strict `> 20` would give `['B4','B3']`"; `02-Q29` → and-mask
  `[T,F,T,F,F]`, or-mask 4 rows; `02-Q02` → `step1` 3 rows, result
  `['b3','b1','b4']`; `02-Q03` → `I3 12.0 / I1 0.0`; `02-Q06` → `['S4','S2']`
  with `clean_units` `[4, 6]`; `02-Q07` → each candidate mask's row set;
  `02-Q08` → `p == q == ['A','C','D']`.
- `exec_b2.py` (03/09): `02-Q05` → `['A2','A4'] 2`; `02-Q10` → `0`, columns
  `['id','priority']`, type `DataFrame`; `02-Q12` → Series/DataFrame/DataFrame,
  `np.int64(7)`, K3 `stock_value` 12, `low_stock` `['K1','K3']`; `02-Q30` →
  `5 4` then `3`; `02-Q09` → `['C1','C4'] 2 2` and the 101 counterfactual → 3;
  `02-Q31` → `200.0`, `2`; `02-Q32` → 3 / 2 / 4; `02-Q33` → 4 / 3 / 2 / 1.
- `exec_b3.py` (05/11): every object's final column list and values, e.g.
  `02-Q37` script A `working [4, 7]` vs script B `working [8, 14]`; `02-Q38`
  `len 5 4 2`, `top ['R3','R5']`, `top` columns include `v`; `02-Q39` printed
  `20` against a `working` sum of 320.
- `exec_b4.py` (02/08): every function run **as written and reordered**, with a
  `CHANGED` marker per call — this is what fixed `02-Q42` (two calls change,
  not one) and confirmed `02-Q17`/`02-Q43`'s "none of them".
- `exec_b5.py` (04/10): every composition's runtime type and value, including
  `02-Q48`'s `Series [False, True, False]` and `02-Q23`'s `0 int` /
  `2.5 float`.
- `exec_b6.py` (06/12): each Route G pipeline **as printed and as corrected** —
  `4 360.0 → 3 285.0`; `5 2 → 5 4`; `3 38.0 → 3 20.0`; `2 360.0 → 2 360.0`;
  `4 120.0 → 5 150.0`; `4 200.0` (and `3 170.0` for the colleague's boundary
  claim); `4 255.0 → 5 330.0`; `4 245.0 → 3 195.0`.

Every distractor was reached by performing its misconception, not invented:
the option values in `02-Q29(c)` (2 = the `&` count, 5 = "R2 too"),
`02-Q27` (155 = duplicate removed, 170 = strict boundary, 125 = both),
`02-Q07(a)` (each mask's actual row set) and every reorder distractor (the
call's value under the *other* order) were all produced by running the wrong
version.

### 7.2 Reverse pass (from the delivered JSON only)

`reverse.py` loads `quiz-02.json`, **parses each question's markdown data table
out of its own prompt**, execs the prompt's own fenced code, recomputes each
key, and diffs. It imports none of the authoring modules, so a mismatch between
the table a student reads and the key would fail:

```
reverse pass: 217 recomputed assertions
all recomputed keys match the delivered JSON
```

Coverage: 190 of the 205 auto-graded cells plus 27 machine-decidable
`choice`/`multi_select` keys.

### 7.3 Low-confidence list

No key is numerically unverified. The following **choice** keys are judgments
rather than computations, verified by reasoning against the taught text rather
than by execution — the review lens should read them first:

- Grain/population claims: `02-Q05(b)`, `02-Q10(b)`, `02-Q10(c)`, `02-Q30(b)`,
  `02-Q02(b)`'s grain blank.
- "Which statement is exact" items: `02-Q11(b)`, `02-Q17(c)`, `02-Q33(b)`,
  `02-Q34(b)`, `02-Q37(b)`, `02-Q44(b)`, `02-Q14(a)`, `02-Q13`'s explanation
  of column survival.
- The reason-selection halves of Route G: `02-Q49(a)`'s "wrong object" framing
  and `02-Q50(a)`'s "the flaw is real but inert" framing.
- `02-Q03(b)` accepts both `0`/`0.0` and `12`/`12.0` — the samples doc's own
  instructor flag (a `NaN` in the column makes `score` a float, so `margin`
  prints as `12.0`). Both forms are keyed, and the part explanation says so.

### 7.4 Rubric discrimination pairs (11 open parts, one rubric per question)

For each rubric: one **alternative-correct** answer (different wording or
route to the same property) that must pass, and one **plausible-wrong** answer
that must fail. I checked each rubric's stated properties against both.

| Question | Alternative-correct (passes) | Plausible-wrong (fails) |
|---|---|---|
| 02-Q24 | "The same payment id is on rows 2 and 4, so one payment is counted twice; the script never checks ids, so the extra row clears the filter." | "$75 appears twice, so one is a duplicate." — fails: the rubric requires the *id* evidence, not a repeated amount (that is exactly `02-Q27`'s trap). |
| 02-Q25 | "The `$30` text can't be parsed, so coercion put `NaN` there and the `notna` filter deleted the row — silently." | "`to_numeric` raised on `$30`, so the row was skipped." — fails: the rubric names this backwards mechanism explicitly. |
| 02-Q26 | "Deriving a column never removes rows, so the count of applications can't move." | "It was computed before the flag line." — fails: the rubric says order is not what protects it. |
| 02-Q27 | "J1 and J3 are different jobs (different ids) that cost the same, and `>=` is inclusive so the $30 job belongs." | "The technicians are different people, so it's not a duplicate." — fails: identity must rest on the ids. |
| 02-Q32 | "V1 and V4 are the only volunteers who are trained *and* have ≥9 hours, so it's 2, not 3." | "The coordinator counted trained volunteers, which is 3." — fails: right number, wrong expression; the rubric requires the combined count. |
| 02-Q37 | "A's copy is made before the doubling, so it keeps the pre-doubling values." | "A's copy is independent, so it isn't affected." — half credit only: independence without *when* the copy runs. |
| 02-Q39 | "Print `working['u'].sum()` if you want the raised figure." | "They're different objects." — half credit: restates the verdict, names no repair. |
| 02-Q49 | "The sum should come from `unpaid`, not `fines`." | "The filter is wrong — it should keep paid fines too." — fails: the rubric says filter and count are both correct. |
| 02-Q50 | "The duplicate is real but its rental is 2 days, so it never enters `long_rentals`." | "Right — corrected to 1 rental and 200." — fails: lets the flaw's existence decide instead of tracing it. |
| 02-Q51 | "K2 and K4 are different delivery ids, so two deliveries simply cost the same." | "They're both $60, so it's probably fine." — half credit at best: no column evidence. |
| 02-Q52 | "'$50 or more' is `>= 50`, so the code matches the policy." | "$50 is a round number so it should count." — half credit: the rubric requires the argument from the printed policy. |

Every rubric names the auto part it must be graded against
("grade (c) against the verdict in (a)"), states a disqualifier, and states a
partial-credit rule — per spec §9.

---

## 8. Balance and cue audit (machine-checked counts)

Produced by `audit.py` over the delivered JSON.

**Correct-option position** (48 `choice` parts; 5 two-option, 25 three-option,
18 four-option):

```
position 1: 16   position 2: 16   position 3: 13   position 4: 3
```

Uniform expectation for that mix is 15.5 / 15.5 / 12.5 / 4.5 — the histogram
matches it. Per slot the worst concentration is 2 of 4 in one position
(slots 01, 02, 03, 11, 12); no slot has a single position carrying more than
half its choices. Eight parts were re-laid-out at assembly time specifically to
flatten this (documented in the build script; only option order changed).

**multi_select** (6 parts): correct-set sizes 3, 2, 2, 2, 2, 2; correct picks
sit at indices `[0,1,2]`, `[1,3]`, `[0,2]`, `[0,3]`, `[2,4]`, `[1,2]` — two are
contiguous, four are not; no option position is a reliable pick.

**Route G outcome spread** (8 items): `both` ×2, `only <figure X>` ×2,
`neither` ×1, and three claim-adjudications resolving to *no correction*,
*only the missing-value claim*, *only the duplicate claim*. No outcome is a
safe default, and "a correction is needed" is right in 5 of 8.

**Reorder-consequence outcome spread** (10 successive-`if` items): one listed
call changes ×7, **two** change ×1, **none** change ×2.

**Feature presence vs feature-is-the-trap** (P(trap | present)):

| Feature | Present in | Is the trap in | P(trap \| present) |
|---|---|---|---|
| Duplicated id row | 5 items (Q24, Q27, Q50, Q51, Q52) | 3 (Q24, Q52, and inertly Q50) | 0.60 — and in Q27/Q51 the duplicate is a *false* alarm |
| Missing value (`NaN` printed) | 3 (Q03, Q33, and coerced in Q25/Q51) | 3 | high by construction, but 2 of the 5 `NaN`-bearing items (Q33, Q51) make the missing value only *one* of several counts |
| `pd.to_numeric` | 2 (Q25, Q51) | 1 (Q25) — in Q51 the parse failure is real but the *quoted claim* about it is only half right | 0.50 |
| Value sitting exactly on a comparison | 21 items | 9 | 0.43 |
| `.copy()` | 11 | 8 (slots 05/11) — inert in Q03 and Q25, where it is just idiomatic | 0.73 within the copy slots, 0.0 outside |
| Quoted stakeholder | 9 (Q06, Q25, Q27, Q39, Q49, Q50, Q51, Q52, Q32) | wrong in 4, right in 3, half right in 2 | 0.44 "the speaker is wrong" |
| Derived column | 16 | 4 | 0.25 |
| Type hints | 8 (slots 04/10) | 3 (Q23, Q48, Q21) | 0.38 |

**Misconception usage** (29 inventory entries): each of M1–M29 is the primary
trap of at least one item; the most-used are M3 (boundary, 9 items), M9
(reorder, 10), M22–M25 (copy family, 8), M26–M29 (Route G family, 8). No
single misconception carries more than 19% of the bank.

**Given-cell leak scan:** zero (every `table` part's given cells checked
against every accept in the same part, after the spec's normalization).

**Prompt-leak screen:** one hit after review — `02-Q12`'s `stock_value` 12
coinciding with K3's printed price (flag 1 in §1). Everything else the screen
raised is a literal that the question is *about* (a fee constant inside a
successive-`if` body, a type name inside a signature, a snapshot's unchanged
values), not a copyable answer.

**Fence balance:** every authored string — prompts, part prompts, option texts,
explanations, model answers, rubrics — has an even ``` count (the seeder checks
prompts only; this is the wider sweep the spec asks the author to do).

**Entity names:** 18 proper names across the bank, **each in exactly one
question**. Numeric signatures (the label-set/value/total combination) are
distinct per item within every slot; individual clean scalars (30, 50, 20.0)
recur across slots, as the brief permits.

---

## 9. Difficulty histogram

Rubric extracted from the reviewed samples (operation count × table size ×
mechanisms combined × subpart count), with the samples' own anchors:

- **Mid anchor (the calibration point):** `02-Q15` = the pacing doc's Q2·2 —
  one function, three calls, one reorder consequence.
- **Mid anchor (table side):** `02-Q01` = the pacing doc's Q2·1 — derive,
  filter, sort, 5 rows, 3 subparts.
- **Hard anchors:** `02-Q03` (missing value + derive-after-filter + sort),
  `02-Q24` (two figures, one duplicate, a written diagnosis), `02-Q44`
  (two versions of one rule, six traced returns).
- **Easy end:** `02-Q10` (one filter that keeps nothing), `02-Q23` (one
  two-line function).

| Band | Items | Count |
|---|---|---|
| Easy | Q04, Q10, Q11, Q14, Q19, Q20, Q23, Q30, Q35 | 9 (17%) |
| Mid | Q01, Q05, Q06, Q07, Q08, Q09, Q12, Q13, Q15, Q16, Q17, Q18, Q21, Q22, Q26, Q28, Q29, Q31, Q32, Q33, Q34, Q40, Q41, Q46, Q47, Q49, Q50, Q53 | 28 (53%) |
| Hard | Q02, Q03, Q24, Q25, Q27, Q36, Q37, Q38, Q39, Q42, Q43, Q44, Q45, Q48, Q51, Q52 | 16 (30%) |

Most items are mid, matching the samples' range. Per-sample totals stay
comparable because each sample pairs an odd (mid-band) slot with an even one,
and the hard bands sit in slots 07–12, i.e. samples 4–6 — a deliberate ramp
across the six practice sittings rather than a spike.

**Timing.** Estimated 5–7 minutes per question (a 5-row position table plus two
short parts, or a three-call return table plus a reorder), so a two-question
sample lands at **11–14 minutes** — inside the 15-minute design and consistent
with the printed paper, whose two questions are `02-Q24`- and `02-Q15`-shaped.

**Printed-paper overlap (intended, per the brief).** The three printed versions
draw on `02-Q24` (v0), `02-Q25` (v1), `02-Q26` (v2) and the `shipping_fee`
shape of `02-Q15` (v0; v1/v2 rename it). Those live in slots 06, 12 and 02,
which hold 4, 4 and 5 items — so a practice sample containing the exact printed
question arrives with probability 1/4 (slot 06, dealt in sample 3), 1/4
(slot 12, sample 6) and 1/5 (slot 02, sample 1).

---

## 10. Final `draws` and required_count

```json
"draws": [
  {"route": "01", "count": 1}, {"route": "02", "count": 1},
  {"route": "03", "count": 0}, {"route": "04", "count": 0},
  {"route": "05", "count": 0}, {"route": "06", "count": 0},
  {"route": "07", "count": 0}, {"route": "08", "count": 0},
  {"route": "09", "count": 0}, {"route": "10", "count": 0},
  {"route": "11", "count": 0}, {"route": "12", "count": 0}
]
```

**Σ counts = 2 = the per-sample size S** (the seeder's computed
`required_count`, confirmed by the dry-run line `required_count=2`). With
`expected_samples = 6` and no `sample_size_override`, the homework/
participation target is **R = min(2 × 6, 53) = 12 required exercises**, which
is the target model. All twelve routes are declared — the ten at count 0 are
declared, not exempted; the rotation dealer serves slots `01,02 | 03,04 |
05,06 | 07,08 | 09,10 | 11,12` for samples 1–6 and then cycles into pass 2 for
extra practice (53 questions ≈ 4.4 passes of the 12-slot rotation).

**What the weld changes, concretely.** The live `data/quiz-02.json` declares
`draws` MCQ 8 + R1 2, so S is currently **10** and — with the grandfathered
`expected_samples = 1` — R is **10**. Seeding this bank takes Σ draws to **2**.
Without the settings flip in the same operation, R collapses 10 → 2; with
`expected_samples = 6` it becomes **12**, the target. 70 legacy rows are
retired (`retired_on` stamped, sources archived — never deleted) and 53
inserted.

**Weld reminder for the seeding session** (`OPERATIONS §2b`, and the reason
this bank must not be seeded piecemeal): run
`seed_questions.py --module quiz-02 --replace-bank`, then immediately set
`expected_samples = 6` and clear any `sample_size_override` on the admin
Quizzes tab. Quiz 2's row is grandfathered at `expected_samples = 1`; seeding
without the flip collapses R from 12 to 2.

---

## 11. Immutability proof

**Not applicable — and stated deliberately.** This is a *fresh* bank replacing
the 32-line scaffold that occupied
`course_contents/modules/02-trace/quiz-02.json` (keys `_README`, `label`,
`quiz_number`, `description`, `blueprint` — no `questions` array, never
seeded). There are no pre-existing questions to preserve, no legacy
`MCQ-*`/`R1-*`/`R2-*` namespace in this file, and nothing in the app's DB is
touched by a dry run. The file was written mechanically
(`json.dumps(doc, indent=2, ensure_ascii=False) + "\n"`), never hand-edited.

Repo state (nothing committed, as instructed):

```
$ git -C dso576-course-contents status --porcelain modules/02-trace/
 M modules/02-trace/quiz-02.json
```

`dso576-apps/data/quiz-02.json` is **untouched** — it still holds the legacy
hybrid described in flag 5, and the copy is Peng's step 3.

---

## 12. Capability requests

**None.** Every finalized sample and every new item mapped onto an existing
part kind and an existing §5 encoding without force-fitting:

- "Write the exact `result`, in row order" → the transformation-1 device in its
  M2 form: a **position** column over every candidate row, pooled with
  `does not appear` plus every position from 1 to *n* (so the pool never leaks
  how many rows survive). Used in 8 items.
- "Give the return value of each call" → `table` with one given call per row.
- "Which call changes after the reorder" → `choice` (or `multi_select` where
  more than one changes) plus a `blanks` for the new value.
- "Series, DataFrame, or one number" → `table` + `pool`.
- "Which object has column X" → `table` + `pool: ["Yes","No"]`.
- Verdict + why → `choice` + low-`min_chars` `text` (transformation 2).
- Recover the hidden comparison → `choice` + closed-trace `blanks`
  (transformation 4).

The one shape I chose *not* to build — a fill-in-the-code item
(`blanks` with `language: "python"`, the FE-10/FE-12 direction) — is supported
by the spec today; it is a content decision for Peng (flag 3), not a
capability gap.

---

## Files

- Bank: `/Users/pengshi/Repos/dso576-course-contents/modules/02-trace/quiz-02.json`
  (53 questions, 12 slot-groups, 134 parts — 48 choice, 36 blanks, 33 table, 11 text, 6 multi_select — 205 auto-graded cells, 11 rubrics).
- Build + verification scripts (scratch, not committed):
  `helpers.py`, `b1.py`–`b6.py`, `assemble.py`, `exec_b1.py`–`exec_b6.py`,
  `reverse.py`, `audit.py` in this session's scratchpad.

---

# Revision 1 — 2026-07-30 (consolidated 4-lens brief applied)

Execution truth came back clean (259/259 keys), so every change below is framing,
anti-guessability, or structure. The bank is still **53 questions / 12
slot-groups**; the file is still uncommitted and still not copied to
`dso576-apps/data/`.

Counts after the revision: **131 parts** (49 choice, 33 blanks, 32 table, 11
text, 6 multi_select), **197 auto-graded cells**, 11 rubrics.

## R1.1 Per-item change list

### A — cross-part leaks (a stem or template that presupposed a sibling's answer)

| Item | Was | Now |
|---|---|---|
| 02-Q01 (b) | "the exact `revenue` of these two orders" (T3, T4 — both survivors) | asks T3 **and T5**, one survivor and one not; part-level explanation added ("a column is derived before any later line decides which rows to keep") |
| 02-Q01 (c) | "Why is T5 absent from `result`?" — handed over (a)'s `p_t5`, and a distractor named the three-row count | "Which statement about this pipeline is exact?" over derive-before-filter / derive-after-filter / sort-removes-rows; no membership asserted |
| 02-Q17 (c) | "Why does the order make no difference here…" — stated (b)'s "None of them" | "Which statement about this function is exact?"; the three options are now equal-specificity claims |
| 02-Q24 (c) | "name the flaw and say why the pipeline let it through" | "is the repeated `payment_id` a real flaw in the ledger, and does it change what the script reports?" — Q50's two-clause shape |
| 02-Q25 (c) | "name the flaw and say why nothing errored" | "is E3 a real expense line, and does it reach the printed figures?" |
| 02-Q26 (b) | "corrected `n_expedited` = …" — named (a)'s answer | two-figure template with the family hedge; `n_reviewed` accepts `5` / `no change` / `unchanged` |
| 02-Q26 (c) | "why the other printed figure is unaffected" | "One line per figure: does the code's comparison move it, and why?" |
| 02-Q27 (b) | "why each one fails" | "does it hold, and why?" (restores the sample's own generic wording) |
| 02-Q31 (b) | "the two expressions that reduce to one number" — named (a)'s answers | names the two expressions themselves, not their kind |
| 02-Q37 (c) | "which script's `working` you would use to report the values before the doubling" | "if you needed the `u` values as they stood before the `* 2` line ran, which script's `working` would give them — and what in that script decides it?" |
| 02-Q39 (c) | "what the teammate would have to change for the print to show the larger total" | "which object does the printed sum read, and what one change would make that sum come out in the hundreds?" |
| 02-Q42 (c) | template named the two changed calls | "give the return value of each call whose value changes, in the order they are listed above" |
| 02-Q43 (c) | "Which additional call…" contradicted (b) = None | "Which other call — one not listed above — would…" |
| 02-Q48 | (b) was a three-blank template presupposing the Series answer | folded into (a): the four options now carry their own values (`False, True, False`), so nothing about the blank count is diagnostic; the old (c) is now (b) |
| 02-Q49 (b) | "corrected value of that figure" | two-figure template with the hedge |
| 02-Q49 (c) | "name the flaw and the smallest change that fixes it" | "One line per figure: does it measure what the write-up says it does, and why?" |
| 02-Q51 (c) | "…are not the same delivery", plus a narrator sentence asserting the answer | neutral ("what in the data decides whether the two Maple rows are one delivery or two?"); the $75 is now attributed to the signed run sheet, i.e. data |
| 02-Q52 (a) | "Which of the colleague's two doubts holds?" | "…which, if either, holds?" |
| 02-Q52 (b) | no hedge | family hedge added |
| 02-Q52 (c) | "why the cutoff doubt does not hold" | "One line per doubt: does it hold, and why?" |
| **Family-wide (a)** | fault words ("the mistake", "the flaw", "the duplicate reaches") and a mechanism name in each stem | one uniform stem on all five: **"Select which of the printed figures, if any, are wrong."** |
| **Family-wide (b)** | singular/plural tell ("each figure" vs "that figure") predicted (a) perfectly | one uniform phrasing on all five, with Q50's hedge: **"Give the corrected value of each figure — they may be unchanged."** Unchanged figures accept the value, `no change`, or `unchanged` |

### B — spoiler titles (all nine flagged, plus two found in the same sweep)

`02-Q10` "When the filter keeps nothing" → "A priority filter over three tickets" ·
`02-Q17` "Checks that add instead of replace" → "A packing surcharge with two weight checks" ·
`02-Q18` "A later check that resets an earlier one" → "A triage priority from pain and stability" ·
`02-Q23` "What the arrow in a signature does not do" → "A function with two return statements" ·
`02-Q25` "A submitted line that never reaches the total" → "Five submitted expense lines, two printed figures" ·
`02-Q43` "When the reorder is invisible, and when it is not" → "An appearance bonus with two points checks" ·
`02-Q45` "A last check that reads what the earlier ones built" → "A discount with two additions and a cap" ·
`02-Q48` "When the inner call hands over a column" → "Three helpers and a comparison against 30" ·
`02-Q50` "A repeated row and a threshold" → "A van-hire ledger and its long-rental figures" ·
plus `02-Q46` "Three interfaces and one boundary value" → "Three interfaces over one column" and
`02-Q49` "Two lines, and the object each one reads" → "A library's unpaid-fine write-up".

### C — option-position re-lay and the longest-option cue

Order changed, content unchanged (ids, texts and explanations travel with the
option). Nine parts re-laid at assembly time — `02-Q01(c)`, `02-Q05(b)`,
`02-Q22(a)`, `02-Q36(b)`, `02-Q47(a)` moved to the last position; `02-Q45(b)`
and `02-Q26(a)` moved to the first; `02-Q49(a)` moved to the third with its two
`Only` options separated; `02-Q07(a)` moved to the second as the offset. Six
more were re-ordered in place while their text was being rewritten
(`02-Q10(c)`, `02-Q14(a)`, `02-Q33(b)`, `02-Q34(b)`, `02-Q41(b)`, `02-Q48(a)`).

Distractors lengthened/sharpened to comparable specificity, without shortening
any key: `02-Q09(b)`, `02-Q10(c)`, `02-Q11(b)`, `02-Q14(a)`, `02-Q17(c)`,
`02-Q33(b)`, `02-Q34(b)`, `02-Q44(b)`. Automated re-check ("is the key more
than 25% longer than the runner-up?") now flags only `02-Q08(a)` ("Yes"/"No",
3 characters vs 2) and `02-Q39(b)` ("Incorrect"/"Correct").

### D — re-skins rewritten

- **`02-Q40` rewritten** from a Q15 clone into a **backward matching** item:
  three fees (4, 14, 25) are matched to the calls that produced them from a
  pool of five calls (two unused), then one swapped-order value. Family
  (successive `if` + reorder) preserved; direction class, encoding and key
  positions all differ from Q15/Q16.
- **`02-Q41` rewritten** from a Q16 clone into an **adjudication** item: a
  trainee's three filled-in return values are marked `correct`/`wrong`
  (pool table, 1 wrong of 3), then one swapped-order call. The key sits at
  option 1, breaking the family's "never first" pattern.
- **`02-Q51` re-cut**: six rows instead of five, the unparseable value in row 4
  instead of row 3, corrected `n` 5 → 6 (Q25 goes 4 → 5), and the repeated-value
  decoy is now structurally different — a *stop* appearing twice on a table whose
  stated grain is **one row per keg**, with different `keg_id`s and different
  amounts. Its near-pair discipline with Q52 (same two-claim surface, different
  resolution) is intact: Q51 = only the missing-row claim holds, Q52 = only the
  duplicate claim holds.

### E — feature inertness and priors

1. **Inert `NaN`:** `02-Q30` gains a `rate` column with one missing value that no
   line of its code reads (row/column/grain counts move accordingly: 5 rows,
   **5** columns, 3 kept). A printed `NaN` no longer predicts that missingness is
   the trap.
2. **Gloss decoupled:** the "course rule: a comparison with `NaN` does not pass a
   filter" line is removed from `02-Q33` (it stands without it — `isna`/`notna`
   are in the code). The gloss now appears in one of the three `NaN` items, not
   all of them.
3. **Legitimately repeated id:** `02-Q51`'s stated grain (one row per keg) makes
   a stop appearing twice correct data.
4. **Quoted speaker flipped:** `02-Q32`'s coordinator now writes a claim that is
   **true** ("Four of our volunteers are either trained or have at least nine
   hours" = the `|` count, 4), so the two-option verdict parts are no longer 4/4
   negative. Its (c) and rubric were rewritten around the either/or reading, and
   the `&`-vs-`|` discrimination survives as the named wrong path.

### F — small fixes

`02-Q02(b)` grain accepts widened to `batch` / `batches` / `production batch` /
`production batches` (case-insensitive) · route_labels `02` and `08` lost their
backticks · `02-Q19(b)` and `02-Q46(b)` gained Q31's cue sentence ("Write the
first exactly as `float(...)` gives it") · `02-Q31` swapped `.mean()` for
`.sum()` (800.0), so no gloss for an out-of-vocabulary method is needed ·
`02-Q48` lost the answer-directing prompt note about `bool(...)` · `02-Q12(b)`
now asks **K2**'s `stock_value` (20) rather than K3's (12, which equalled K3's
printed price) — this keeps the finalized sample's data untouched, which I
preferred to editing it · `02-Q45`'s cap moved 12 → 13 so no return equals its
own argument · `02-Q39`'s rubric now credits the third repair (drop `.copy()` so
both names refer to one table) and notes what that costs · `02-Q37`'s rubric
states that naming Script B scores zero · `02-Q01(b)` gained the part-level
explanation it was missing · all 13 student-facing author-rationale sentences
("The identifiers are neutral because…") deleted · workload trimmed on the two
extremes: `02-Q36` 9 cells → 6 (its flag part is now one selection) and
`02-Q35` 9 → 6 (its column-existence part is now one selection).

**One extra fix found while re-executing:** `02-Q36`'s flag threshold was
`>= 30`, under which the flag triple is `False, False, True` whether you read
the updated column or the original — the part did not discriminate at all. It is
now `>= 24`: updated → `False, True, True`, original → `False, False, True`,
which is exactly the distractor. (24 also keeps the threshold out of the printed
values, where 25 would have been copyable.)

### G — structural (adopted as directed)

Slot ids **09↔11** and **10↔12** swapped, so the second difficulty band no
longer replays the first band's family order:

| Sample | Slots | Families |
|---|---|---|
| 1 | 01 + 02 | filter/sort trace + successive `if` |
| 2 | 03 + 04 | grain & object kind + composition |
| 3 | 05 + 06 | copy state + flaw-reaches-a-number |
| 4 | 07 + 08 | harder trace + harder successive `if` |
| 5 | 09 + 10 | harder copy state + harder flaw |
| 6 | 11 + 12 | counting idioms + harder composition |

Every sample still pairs a table/trace question with a
function/composition/judgment one. Route ids on all 53 questions,
`route_labels` and the `draws` list were regenerated together; the swapped
slots all draw 0, so `required_count` is untouched at 2.

## R1.2 New position histograms

| Option count | Parts | pos 1 | pos 2 | pos 3 | pos 4 |
|---|---|---|---|---|---|
| 2 | 5 | 3 | 2 | — | — |
| 3 | 26 | 7 | 10 | 9 | — |
| 4 | 18 | 5 | 5 | 5 | 3 |
| **All** | **49** | **15** | **17** | **14** | **3** |

Before the revision: 3-option was 11/11/4 with the key first in 11 of 26;
4-option was 4/6/5/3 with the reorder family never first.

**Reorder-consequence family** (the seven 4-option "which call changes" parts in
slots 02 and 08): positions 3, 2, 4, 2, **1**, 4, **1** — the key is first in two
of seven, and option 1 is no longer always the free-elimination
below-threshold call.

**Flaw family** (the eight verdict parts in slots 06 and 10): positions
3, 3, **1**, 3, 3, 4, **1**, 2 — the key is first in two of eight (it was never
first), and the "second `Only` listed is the right one" pattern is gone: Q26's
correct `Only` is now listed first, Q49's two `Only` options are no longer
adjacent, and in Q24/Q25 the key is `Both`.

**Two-option verdicts** (5 parts): 3 at position 1, 2 at position 2, and one
quoted speaker (Q32's coordinator) is now **right**.

**Outcome spread, flaw family:** `both` ×2, `only <one figure>` ×2, `neither`
×1, `no correction needed` ×1, `only the missing-row claim` ×1, `only the
duplicate claim` ×1.

## R1.3 Re-execution transcripts (every touched key)

All under `uv run --with pandas
python …` (pandas 3.0.5). Forward transcript — `exec_rev1.py`:

```text
02-Q12  K2 stock_value: 20 | len(low_stock): 2
02-Q30  rows 5 cols 5 kept 3 ['H1', 'H3', 'H5']            (rate NaN never read)
02-Q31  Series DataFrame DataFrame | float(sum) = 800.0 | mask sum = 2
02-Q32  m1.sum() 3 | (m1&m2).sum() 2 | len(vol[m1|m2]) 4 ['V1','V2','V3','V4']
        claim "four are either trained or >= 9 hours" -> True
02-Q36  d.u [15, 25, 35] flag [False, True, True] | snap.u [10, 20, 30]
        flag read off the ORIGINAL column would be: [False, False, True]
02-Q40  permit_fee(3,False)=4  (4,False)=9  (4,True)=14  (10,False)=20  (10,True)=25
        distinct fees: [4, 9, 14, 20, 25] | after the swap, (10,False) = 9
02-Q41  copay(3,False)=15 vs trainee 25 -> wrong    | after swap 15
        copay(6,False)=5  vs trainee 5  -> correct  | after swap 15 CHANGED
        copay(2,True)=0   vs trainee 0  -> correct  | after swap 0
02-Q45  discount(10,False)=5 | (9,True)=10 | (12,True)=13; cap-first (12,True)=15 CHANGED
02-Q51  printed: 5 280.0 | corrected: 6 355.0 | distinct keg_ids 6 of 6 | Maple rows ['G2','G3']
02-Q35  cols — source ['id','u'] a ['id','u'] b ['id','u','w']
02-Q48  Series [False, True, False] | total 77.0 | over(total, 30.0) True
```

Reverse pass (`reverse.py`, reading ONLY the delivered JSON, rebuilding each
question's data from its own prompt table and executing its own fenced code):

```text
reverse pass: 227 recomputed assertions
all recomputed keys match the delivered JSON
```

That is up from 217, because the revision added machine verification of the
**reorder-consequence keys** themselves. For `02-Q15`, `02-Q16`, `02-Q17`,
`02-Q18`, `02-Q40`, `02-Q41`, `02-Q42`, `02-Q43` and `02-Q45` the harness now
swaps the two `if` blocks *in the question's own prompt source*, executes both
variants, and derives which call changes and what it returns — so the (b)/(c)
keys are executed rather than asserted. Sample of the per-question log:

```text
02-Q15: a.c1=5 a.c2=22 a.c3=30 b:correct=c3 c.v=12
02-Q16: a.c1=silver a.c2=gold a.c3=review b:correct=c2 c.v=silver
02-Q17: a.c1=0 a.c2=9 a.c3=13 b:correct=none
02-Q40: a.f4=permit_fee(3, False) a.f14=permit_fee(4, True) a.f25=permit_fee(10, True) b.v=9
02-Q41: a.r1=wrong a.r2=correct a.r3=correct b:correct=c2
02-Q42: a.c1=2 a.c2=11 a.c3=15 b:correct=['c2','c3'] c.v15=8 c.v20=8
02-Q43: a.c1=0 a.c2=50 a.c3=0 b:correct=none c:correct=p20f
02-Q45: a.c1=5 a.c2=10 a.c3=13 b:correct=c3 c.v=15
02-Q51: b.n=6 b.r=355.0 a:correct=missing_only
```

Bank-level audit re-run after the revision: untaught-construct sweep **zero
hits**; given-cell leak scan **zero**; no entity name in more than one question;
prompt-leak screen down to items where the value is inherent to the family (a
fee constant inside the function being traced, a type name inside a signature, a
snapshot's unchanged values) plus one deliberate case — `02-Q01(b)`'s T5
revenue is `1 × 60`, so it equals the printed `unit_price`; that the largest
revenue belongs to an absent row is the item's point, and any `qty == 1` row
would have the same property.

## R1.4 Dry-run, verbatim

```text
$ cd /Users/pengshi/Repos/dso576-apps/scripts && uv run python seed_questions.py \
    --dry-run --module quiz-02 --data-dir /Users/pengshi/Repos/dso576-course-contents/modules/02-trace
[quiz-02] validation OK: 53 questions, 12 route(s), required_count=2.
dry-run: validation OK — no DB writes.
```

Zero errors, zero warnings. `draws` unchanged (`01` and `02` at 1, the other ten
declared at 0); Σ = 2 = the per-sample size; R = min(2 × 6, 53) = 12 with
`expected_samples = 6`.

## R1.5 Two notes for the samples doc

Both are divergences the revision introduced against
`02-quiz-samples.md` (commit `5a23bcd`), neither of which changes a sample's
data or its solution:

1. **`02-Q12`** — the bank asks K2's `stock_value` (20) where the sample asks
   K3's (12). Data and mechanics identical; this removes a copyable coincidence.
2. **`02-Q51`** — the bank item is now a six-row keg run rather than the
   five-row delivery table in the doc's Route G section. If you want the doc to
   track the bank, that section needs the new table; if you would rather keep
   the doc's version, say so and I will restore it and re-cut the novelty
   argument another way.
