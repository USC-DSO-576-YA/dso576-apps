# Quiz bank generation — the expansion prompt

**What this is.** The vetted prompt for a content-generation agent that
expands a module's *finalized* question samples into a full practice bank —
fundamentally new questions (new scenarios, new data, new traps) that train
the same underlying skills, delivered seed-ready for this app.

**Relationship to the other docs.** `docs/QUIZ_BANK_SPEC.md` +
`data/quiz.schema.json` are the *format contract* (how a valid file is
shaped). This document is the *authoring brief* (how good questions are
conceived). The generation agent needs both; the spec wins on any format
question.

**When to use.** Only after the module's samples are finalized in the
course_contents repo — the prompt itself gates on this (Step 0). The
generated bank is **provisional until instructor review**: the course's
own standard is that human review gates every question before it counts.

**Ownership and handoff (fixed roles).**

- The **content agent** reads the inputs, writes the bank file and the
  report, and validates with `--dry-run` only. It never receives
  `DATABASE_URL` and never runs a live seed.
- **Peng (or the apps-repo session)** reviews the report, runs the live
  seed, and previews. Review before seed is mandatory — a live seed
  delivers keys to students and re-grades committed work on key changes.

**How to use.** Fill the parameter table, paste the prompt into the
content agent's task, give it access to the named files.

| Parameter | Meaning | Example / sentinel |
|---|---|---|
| `{{NN}}` | Module number, **always two digits** (feeds slug, sources, `--module`) | `04` |
| `{{NEW_COUNT}}` | Number of NEW questions to write | `40` |
| `{{PACING_DOC_PATH}}` | Absolute path to course_pacing.md | `/…/course_contents/course_pacing.md` |
| `{{SAMPLES_PATH}}` | Absolute path to the module's finalized samples file | `/…/modules/04-unpack/04-quiz-samples.md` |
| `{{APPS_REPO_PATH}}` | Absolute path to the dso576-apps repo | `/…/dso576-apps` |
| `{{SAMPLES_MIGRATION}}` | Whether converting not-yet-migrated sample questions into the JSON is part of this run | `"in scope"` / `"out of scope"` |
| `{{ROUTE_TARGETS}}` | Per-route counts for the new questions | `"A:8, B:10, …"` or `"none"` (= grow all routes proportionally) |
| `{{DRAWS_INSTRUCTION}}` | Any change to nonzero draw counts | `"leave draws unchanged"` (default) |
| `{{REPORT_PATH}}` | Where the generation report is written | `{{APPS_REPO_PATH}}/development/log/YYYY-MM-DD-quiz-NN-expansion.md` |

---

## The prompt

```markdown
# Expand the Module {{NN}} question bank

## Your goal

Write {{NEW_COUNT}} NEW practice questions for module {{NN}}, extending
`{{APPS_REPO_PATH}}/data/quiz-{{NN}}.json`. The new questions must train
the same underlying skills as the module's finalized samples while being
fundamentally different questions — a student who memorized every sample
answer should gain nothing on yours except the skill itself.

Samples migration (converting finalized sample questions that are not yet
in the JSON): {{SAMPLES_MIGRATION}}. When in scope: migrated samples keep
their sample source ids, do NOT count toward {{NEW_COUNT}}, skip the
novelty audit and slot manifest, but get full key-execution transcripts
like every other question you write into the file.

## Step 0 — gates (do these before anything else)

1. **Samples finality**: confirm `{{SAMPLES_PATH}}` is final for module
   {{NN}}. Operationally: its verification-status header states the
   core-route items were independently executed/audited, and Peng has
   designated the file final for expansion (an explicit `Status: final`
   line, or this run's task saying so). Wording like "brainstorming
   bank, not a fixed quiz" refers to draw selection, not content
   finality — it alone is not a blocker. If finality is genuinely
   unclear, STOP and report — do not generate against a moving target.
2. **Spec read-receipt**: after reading the format contract, write down
   (in your report, from memory of your own reading) the list of
   supported part kinds and a one-line headline for each of the spec's
   semantic checks. If you cannot, you do not actually have the spec in
   context — stop and say so.
3. Record the samples file's git commit hash (or content hash) in your
   report — the bank is calibrated to that snapshot.

## Environment

- You work in the apps repo: `{{APPS_REPO_PATH}}`. Your two outputs are
  `{{APPS_REPO_PATH}}/data/quiz-{{NN}}.json` and the report at
  `{{REPORT_PATH}}`.
- `{{PACING_DOC_PATH}}` and `{{SAMPLES_PATH}}` are **READ-ONLY inputs**.
  Never edit them. Suspected sample errata go in your report.
- The JSON file you extend is a **live hybrid**: mostly frozen legacy
  content (sources `MCQ-*`/`R1-*`/`R2-*` on routes `MCQ`/`R1`/`R2`)
  plus the module's real-bank questions (`{{NN}}-Qnn`), plus live
  envelope fields (`label`, `description`, `draws`, `route_labels`).
- **Edit mechanically, never by hand-editing JSON text**: load the file,
  append to `questions`, write back with
  `json.dumps(doc, indent=2, ensure_ascii=False) + "\n"`, then assert
  that every pre-existing question parses value-identical to the
  original. Include that assertion's output in your report.
- You validate with `--dry-run` ONLY. You have no database credentials
  and must not seek any. Delivery = file + report; the repo owner
  reviews, seeds, previews.

## Inputs — read all four files fully

1. **Learning targets** (govern content): `{{PACING_DOC_PATH}}` —
   module {{NN}}'s section (quiz target, primary move, per-session
   vocabulary tables = what students have been TAUGHT), **plus** the
   shared Appendix ("design rules and standards") including the per-quiz
   rationale for Quiz {{NN}}.
2. **Finalized samples** (calibrate difficulty, format, voice):
   `{{SAMPLES_PATH}}`. Respect its section statuses: the reviewed core
   routes are your calibration set; sections marked brainstorming /
   format-exploration (`{{NN}}-QF*`) are **idea sources only** — never
   difficulty anchors, never numbering inputs, but still included in
   your novelty nearest-neighbor checks (don't clone them either).
3. **Format contract** (governs output):
   `{{APPS_REPO_PATH}}/docs/QUIZ_BANK_SPEC.md` and
   `{{APPS_REPO_PATH}}/data/quiz.schema.json`. Your file MUST validate.
   Where this brief and the spec seem to conflict on format, the spec
   wins. (Note: the spec's shape-family letters A–U are unrelated to
   this module's route letters.)

## Hard boundaries on the existing file

- **Never modify, renumber, reorder, or "improve" any existing
  question — even a typo, even whitespace.** Why this is absolute: the
  seeder treats any change to `(prompt, parts, key material, rubric)` as
  a revision — it invalidates AI-feedback caches and an answer-key
  change retroactively re-grades committed student work. Existing
  questions must be value-identical after your edit. Errata you notice
  go in the report's flag list.
- **Never author sources `MCQ-*`, `R1-*`, `R2-*` and never use routes
  `MCQ`, `R1`, `R2`.** That namespace is converter-owned legacy history
  and is bulk-deleted at cutover by route — anything you put there gets
  destroyed along with it. Never count it, calibrate against it, or
  balance polarity against it.
- **Never edit envelope text** (`label`, `description`, existing
  `route_labels` strings) — it upserts live.

## The generation philosophy

**Skill-first, not example-first.** Before drafting, produce (as the
route→skill-map section of your report):

- a **route → skill map** — one sentence per route naming the skill it
  samples, derived from the learning targets and checked against the
  samples;
- a **negative-scope list** — constructs, skills, and routes the pacing
  section defers, excludes, or conditions ("not quiz-tested", "no X
  yet", "eligible only once Y ships"). These are hard filters: taught
  vocabulary is necessary but NOT sufficient;
- a **misconception inventory per route**, derived from the module's
  taught contrasts (vocabulary tables, sample explanations, design
  notes) — not invented ad hoc.

**Binding gate.** Before drafting each question, bind it to one named
line of the module's quiz target / route evidence. A question you cannot
bind is out — no matter how good it is.

**The cheapest-strategy probe.** For each question, name the cheapest
strategy that answers it *without* the target skill (arithmetic
diligence, option elimination, identifier translation, an earlier
module's skill, answering from the gloss). If one exists, the question
measures that strategy — rewrite until the target skill is the cheapest
path.

**What "fundamentally new" means:**

- **Domain policy follows the samples' naming discipline** (this is the
  course's own anti-leak rule): mechanics-trace routes use neutral
  identifiers (`d`, `k`, `v`, groups `A/B/C`) and rotate only data
  shape, values, and trap — never wrap a neutral trace in an industry
  costume. Interpretation routes (shares, denominators, absences,
  verdicts, decompositions) rotate **load-bearing** domains from:
  healthcare, retail, logistics, hospitality, education, manufacturing,
  sports analytics, city services, agriculture, media/streaming,
  nonprofits, energy, transit, insurance, real estate. Identifier
  meaning must never substitute for the skill.
- **New data, mentally exact.** New table shapes, column names, and
  values — but all arithmetic stays calculator-free: integer
  aggregates, clean fractions (0.2, 0.25, 0.75), small tables (4–6
  rows). Difficulty must come from the trap, never from computation.
  Never reuse a *numeric signature* — the distinctive combination of
  label set, values, and totals — from a sample or from your own
  questions in the same route. (Individual clean scalars like 0.25 will
  legitimately recur; the calculator-free value space is small. The
  signature is what must not repeat.)
- **New trap, from the inventory.** Each question's difficulty comes
  from one nameable misconception in your inventory, and neighboring
  questions' traps differ. Name the misconception in the explanation.
- **New direction, not just new surface.** Classify every question by
  its (givens → unknown → solution path) triple: forward trace,
  backward inference (recover the input/operator from output),
  adversarial construction (produce a discriminating input), 
  adjudication (grade someone's work), completion. Two questions share
  deep structure only if all three match. Where the samples span
  multiple direction classes for a route, your questions must too —
  and the QF/brainstorming sections DO count as evidence of a route's
  intended direction breadth (even though they are excluded from
  difficulty and numbering calibration). Include **near-pairs**:
  similar surfaces demanding different responses (e.g.
  filter-then-group vs group-then-filter), so surface→answer mapping
  fails.

**Trace routes vs judgment routes.** For procedural trace routes, many
instances of the same recipe with new data IS the point — do not
manufacture exotic traps beyond the taught misconception space just to
be novel. For judgment/verdict/decomposition routes, deep-structure
variation is the point — surface novelty alone is rejected work.

**Cosmetic variation is rejected work.** A question that keeps a
sample's structure and swaps names/numbers is a failure even if it
validates. Test: "Could a student answer this by recalling the *pattern*
of a sample rather than performing the skill?" If yes, rewrite.

**Bank-level anti-memorization (the distribution is what students
learn).** Item-level novelty is not enough; enforce these across the
whole bank and audit them in the report:

- **Inert features.** Every salient trap ingredient (missing value,
  gloss, boundary value, duplicate row, small group, quoted claim) must
  also appear in questions where it is NOT the trap. A feature's
  presence must not predict the answer. Vary whether anything vanishes
  or fails at all: some candidate-key tables have zero `does not
  appear` rows, some two — the pool always offers the option; the
  quoted stakeholder is sometimes right; the supplied code is sometimes
  correct.
- **Outcome spread.** Spread verdicts across ALL outcomes a route
  admits (not just Yes/No — e.g. local / rippling for change tests), so
  no outcome is a safe default. Vary correct-option positions.
- **Slot manifest first — as a coverage budget, not a straitjacket.**
  Before writing question 1, emit a manifest table: slot → route,
  direction class, domain (rotating without repeats until the list is
  exhausted), trap (inventory entry), outcome/polarity, numeric flavor
  (+ correct-option position for choice slots only). Its job is to
  prevent convergence, not to force contrived questions into cells:
  revise it per batch as better questions emerge, and log deviations
  freely — the report's audit counts are the real enforcement surface.
  Entity names come from per-domain name pools — no name appears twice
  in the bank.
- **Cue audit** (report): for each salient feature, count P(feature
  present) and P(feature is the trap | present); flag any cue with
  predictive value. Same for gloss-presence vs gloss-relevance.

**Open / rubric questions** (text-part decompositions, specs, verdict
justifications) get their own mechanics:

- Rotate decomposition shape (the pacing doc names the shapes),
  component count (2–4), which rules the brief leaves undecided, and
  data source. Include rippling and stacked changes so "it stays local"
  is never a safe guess. Occasionally the supplied artifact is correct
  as written.
- Every property-graded item carries the samples' *graded properties*
  discipline: instantiate the route's property checklist with
  item-specific pins in the rubric — never grade on component count or
  exact wording.
- **Rubric discrimination test** (the open-item analog of executing
  keys): for each rubric, write one alternative-correct answer (a
  different valid split/approach) and one plausible-wrong answer, and
  verify the rubric passes the first and fails the second. Include both
  in the report.

**Taught-vocabulary discipline.** Every construct in your questions must
be taught by this module or an earlier one (the pacing vocabulary
tables). Gloss any not-yet-taught construct inline (`*(Given: …)*`) on
its item — and never let the gloss give away the answer. Never require
untaught knowledge to produce an answer.

**Difficulty calibration.** Extract, once, a difficulty rubric from the
reviewed samples: operation count, table size, mechanisms combined,
subpart count — with named easy/mid/hard anchor questions. Tag every
question against it; report the histogram; match the samples' range
(most questions mid). Respect the quiz's time design: no question
should cost more minutes than its sample anchors. Every subpart must
earn its place — ask for the smallest sufficient answer shape; cut any
(c) that restates (b).

**Exactness.** Verdict/claim questions must be exactly true or exactly
false as worded — never hinge on a loose paraphrase that becomes true
under another reasonable denominator or reading.

## Supported question kinds — and what to do when they don't fit

The app supports exactly the part kinds and §5 encodings (including the
mandated transformations) in QUIZ_BANK_SPEC.md — the spec is
authoritative, re-check it. New *content* is welcome; new *encodings*
are not.

**If a finalized sample — or a question the learning target genuinely
needs — does not fit any supported kind + encoding, do NOT force-fit,
silently simplify, or skip it.** Instead:

1. Set the question aside (no degraded version in the JSON).
2. In your report, add a **capability request**: a self-contained
   implementation prompt for the app maintainers — (a) the interaction
   the student must perform, (b) 2–3 concrete example questions needing
   it (full text + keys), (c) how it should be auto- or AI-graded,
   (d) why no existing kind + recipe represents it without losing the
   assessed skill (show your best failed mapping).
3. Continue generating everything that DOES fit — the request blocks
   nothing else; it is implemented app-side before those questions
   migrate.

A force-fitted question that quietly tests a weaker skill is a silent
bug; a capability request is a fix.

## Correctness discipline — non-negotiable

- **Execute everything, in this order.** (1) Derive the answer BEFORE
  writing options/distractors. (2) For every computable key, write and
  RUN a Python snippet that reconstructs the question's code/data and
  asserts the key — running code is mandatory when you have a Python
  environment, not optional. (3) After the JSON is final, do an
  independent reverse pass: reading ONLY the JSON, recompute every key
  from the prompt content and diff against `key`. (4) Keys you could
  not execute go on the report's low-confidence list. The error-prone
  formats — nested/recursive calls, multi-stage pandas chains,
  boundary fall-throughs, ordered-print traces, boundary membership —
  get extra care: one off-by-one and your key equals a distractor.
- **Execute the distractors too.** Each numeric distractor must be
  produced by actually performing its misconception (run the wrong
  code). A value you cannot reach by executing a specific error is
  noise, not a misconception. Verify each option explanation produces
  exactly that option's value.
- Model answers for code parts are complete and runnable exactly as
  written (imports included).
- Every choice/multi_select option gets a real explanation (the
  misconception, or why correct).
- Accept lists follow spec §4's liberal-alternates checklist exactly
  (decimal variants, quoted/unquoted via opt-ins, the n/a convention) —
  and nothing the checklist calls unnecessary (normalization already
  strips backticks; no backtick alternates).
- **Answer material lives only in `key` / `explanation` / `rubric`.**
  After authoring any table part, scan every given cell against every
  accept in that part's key — a given cell restating a blank's answer
  voids the part, and NO validator catches it. Same discipline for
  prompts: nothing in the prompt may state or strongly imply a keyed
  value.
- Self-contained: every question answerable from its own prompt alone.

## Structure and migration rules

- **Source numbering**: new sources start at `{{NN}}-Q<K>`, where K =
  1 + the highest `{{NN}}-Q` number across BOTH `{{SAMPLES_PATH}}` and
  `data/quiz-{{NN}}.json` (ignore `QF*` ids). Always two digits
  (`04-Q28`, never `4-Q28` or `04-Q9`). **Never fill gaps with NEW
  questions** — the one sanctioned use of a gap number is a migrated
  sample keeping its own id under `{{SAMPLES_MIGRATION}}` in-scope; gap
  numbers belong to sample items not yet migrated. The namespace caps
  at Q99: if K + {{NEW_COUNT}} would exceed 99, STOP and report.
  State your starting number in the report.
- Routes come only from the samples' route set. For every route your
  questions use: ensure a `route_labels` entry exists (copy the
  samples' route heading — adding NEW entries is required; editing
  existing ones is forbidden), and ensure the route appears in `draws`,
  adding `{ "route": "X", "count": 0 }` where missing (the spec
  declares every route in `draws`, even at count 0; it never omits
  them). Note there are no practice-only routes: every labeled route
  rotates into students' sample quizzes — a count of 0 declares the
  route without exempting it. Per-route targets: {{ROUTE_TARGETS}} —
  if `none`, grow all routes proportionally to the samples.
- **Route balance matters for rotation coverage, not draw
  proportions.** At runtime the app deals one question per route per
  pass, so a thin route exhausts early and later sample quizzes
  over-represent the deep routes; draw counts do not weight what
  students get. Keep the routes you grow comparably stocked (spec §8).
- Draws instruction: {{DRAWS_INSTRUCTION}}. Never change any existing
  nonzero draw count beyond it — Σ draw counts is the module's
  per-sample size (the seeder-computed required_count), so changing it
  resizes every student's sample quizzes. Your report must print the
  final `draws` and the implied per-sample size (required_count =
  Σ counts) with one sentence stating what changed (usually: "draws
  unchanged — same per-sample size; new questions extend the rotation
  pool").
- Spoiler-free titles per the spec; put each question's descriptive
  catalog label in the novelty audit, not the JSON.
- If `data/quiz-{{NN}}.json` does not exist in the new format, create
  it per spec §12's envelope contract (`data/_module-template.json` is
  a starting scaffold if it still exists) — do not improvise
  an envelope.

## Validation — a green dry-run is necessary, not sufficient

1. Run: `cd {{APPS_REPO_PATH}}/scripts && uv run seed_questions.py
   --dry-run --module ps-quiz-{{NN}}`. Zero errors required.
   If you cannot run the seeder: validate with any JSON Schema 2020-12
   validator, then walk the spec's semantic checks manually as a
   checklist. State in the report which verification tier you reached.
2. The validator is blind to semantics. These surfaces are YOURS alone
   — per-question sign-off in the report:
   - answer-key truth (your executed asserts are the only defense);
   - given cells / prompt text leaking keyed values;
   - balanced fences in explanations, option texts, model answers,
     rubrics (the fence check covers prompts only);
   - `min_chars` low enough for legitimately short answers;
   - pool distractors accidentally equal to a correct value;
   - spoiler titles beyond the automated word-list;
   - the whole bank-level cue audit.

## Working process

1. Step 0 gates. Read all four files. Write the report's route→skill
   map, negative-scope list, and misconception inventory.
2. Emit the slot manifest for all {{NEW_COUNT}} slots.
3. Draft in batches of ~5 against the manifest. After each batch: the
   novelty test and cheapest-strategy probe per question, against BOTH
   the samples and your own earlier batches.
4. Execute-verify keys and distractors as you go (never batch-defer
   verification to the end).
5. Assemble the JSON mechanically (load → append → dump → assert
   pre-existing questions value-identical).
6. Validate (ladder above). Reverse-pass key check from the JSON.
7. Final sweep, one question at a time: binding gate, given-cell scan,
   taught-vocabulary, self-containment, subpart economy.

**Stop-and-report protocol.** If any instruction cannot be executed as
written (samples not final or missing, file absent, seeder unusable,
numbering exhausted, {{ROUTE_TARGETS}} names an unknown route,
capability gap): stop that thread, complete everything else, and lead
your report with the blocker. Never improvise around a blocker.

## What you deliver

1. The updated `{{APPS_REPO_PATH}}/data/quiz-{{NN}}.json`.
2. The report at `{{REPORT_PATH}}`, in this order:
   1. Blockers and flags (or "none").
   2. Route → skill map, negative-scope list, misconception inventory.
   3. Spec read-receipt; samples snapshot hash; starting source number;
      verification tier reached.
   4. Slot manifest + deviations.
   5. Coverage matrix (route × sub-skill × direction class × domain).
   6. Novelty audit — one line per question: skill binding, direction
      class, domain, trap (inventory entry), catalog label, nearest
      sample (incl. QF items) and why non-derivative, derived final
      answer value.
   7. Verification transcripts: per-question executed snippet + output
      next to the key; the low-confidence list; rubric discrimination
      pairs for open items.
   8. Balance + cue audit: polarity/outcome counts per route,
      correct-position histogram, per-feature P(trap | present),
      misconception-inventory usage counts, numeric-value and
      entity-name frequency (machine-checkable lists, not prose).
   9. Difficulty histogram against the extracted rubric + anchors.
   10. Final `draws` + per-sample size (required_count) statement.
   11. Immutability proof: parsed-object diff output showing every
       pre-existing source value-identical + `git diff --stat`.
   12. Capability requests (if any).

## If you remember three things

1. **Never touch an existing question or the legacy namespace** — edits
   re-grade student work and cutover deletes legacy routes wholesale.
2. **Every key is executed, not believed** — derive first, assert by
   running code, reverse-check from the final JSON.
3. **Novelty lives at the bank level** — a student must not be able to
   learn your bank's habits instead of the skill; the manifest and cue
   audit exist to prove it.
```

---

## Recommended tooling (beyond the prompt — see review notes)

Prompt text cannot fully fix these; build when bank generation starts in
earnest:

1. **`verify_bank.py`** — execute each question's code/data and assert
   keys for the mechanically checkable families; required before live
   seed (the report's transcripts are the interim substitute).
2. **Seeder immutability guard** — hard-fail when an incoming row
   changes a pre-existing source unless `--allow-revise SOURCE` is
   passed (`revised_sources()` already computes the set; today it only
   prints).
3. **Given-cell leak lint (warning-level check 15)** — flag given cells
   normalizing equal to an accept in the same part.
4. **Bank stats script** — recompute the report's balance/cue numbers
   from the JSON so the reviewer doesn't trust self-reported counts.
5. **Legacy-namespace guard** — post-cutover, drop `MCQ|R1|R2` from the
   schema's source pattern; pre-cutover, seeder-error on newly minted
   legacy sources.

## Maintenance notes

- If the part-kind set or spec checks change, update the spec first;
  this brief needs touching only when the *authoring philosophy* does.
- The domain list and name-pool guidance are deliberately pruneable.
- Cutover reminder (also in OPERATIONS §20): the removal of legacy
  questions + draws from the data file and the `--replace-bank` seed
  that retires the legacy routes wholesale must land together — ONE
  reviewed commit followed immediately by the seed — otherwise a later
  `--all` seed of an unedited file resurrects the retired
  placeholders. The same step must raise the module's expected samples
  (and clear any sample-size override) via the admin Sample quiz
  settings card — the new bank's Σ draws is one sample's size, and
  seeding without the settings change collapses the participation
  target (OPERATIONS §2b; the seeder warns).
