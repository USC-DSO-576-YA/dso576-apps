# 2026-07-23 — Practice quiz: parts-based question model (design plan, v2)

Status: **DESIGN FINAL (v2 + verification fixes) — approved for
implementation.** v1 was audited by three independent review agents
(architecture/extensibility, security-boundary/grading,
content-pipeline/migration/DX); all three returned "right abstraction, fix
the listed gaps before building". v2 folded in every accepted finding; all
three reviewers then re-verified v2 and approved, with their final small
items (purge-by-route cutover, multi_select gate softening + empty-cell
convention, banned-key id check 14, converter explanation fill rule,
strict-Accept TOC rewrite, low-min_chars spec instruction) folded into
this final text.

## 1. Why

The real quiz bank (authored in the course_contents repo, modules 01–08 done,
09–13 exemplared in the pacing doc) uses question shapes the current two-type
model (`mcq` / `short_answer`) cannot represent. A full inventory found ~21
authoring shapes across ~194 bank items + 13 pacing exemplars. The decisive
structural fact: **most bank items are multi-part** — an MC stem plus a
fill-in table, a verdict plus a one-line justification, code plus a
self-trace. No set of flat single-answer types fits that; the unit of
interaction must move from "question" to "part".

Nothing is live (no real students, bank still in flux), so schema, JSON
formats, and architecture are all changeable. Decisions confirmed with Peng:

- **Hybrid grading** — exact parts auto-grade at commit; open parts keep the
  async AI-feedback flow.
- **Difficulty is dropped** — the bank doesn't author it; selection
  reorganizes around the bank's Route/Group structure.
- **Draw + practice-more stays** — the existing design (blueprint picks =
  homework set, whole remaining bank appended for practice,
  `buildPoolOrder`) is preserved, re-based on routes.
- **The handoff spec lives in THIS repo** (`docs/QUIZ_BANK_SPEC.md` +
  `data/quiz.schema.json`); the content agent in course_contents is pointed
  at it and generates seed-ready per-module JSON. course_contents is never
  written from here.

## 2. Evidence → abstraction

Bank formats (A–Q from modules 01–08) + pacing-doc additions (R–U from
09–13) collapse onto **six part kinds**:

| Part kind | Interaction | Grading | Covers bank formats |
|---|---|---|---|
| `choice` | pick one option | auto | A (MC), I (verdicts), H (operator recovery) |
| `multi_select` | pick exactly N / all that apply | auto | E (bounded select), F (true-statement lists) |
| `table` | grid with given + blank cells; optional choice pool | auto | B (value/type grids), D (matching), N (loop traces), O (git-state), S (plan adjudication = pool `approve/reject/revise`) |
| `blanks` | inline blanks in a code/prose template | auto | G (fill-in-blank), C (ordered-output transcription), H |
| `text` | free prose (textarea, paste-blocked) | AI | J (one-liners), P/Q (open specs, decomposition), T (control artifacts — one text part per required field), I justifications |
| `code` | Python editor (paste-blocked) | AI | K (code-writing), L (diagnose+fix), M (loop completion), R (construct a discriminating input), U (diff review) |

R, T, U need no new machinery — they are prompt content (a diff, a contract,
check output) plus text/code parts.

**Honesty notes from review** (own the trade-offs):

- The dominant bank shape is *auto part + open justification*, so most
  items are hybrid and still trigger one LLM eval. Auto-grading buys
  instant partial feedback and per-cell marks, not eval-cost elimination.
- **Canonical transformation for "write the exact grouped result"** (the
  backbone of modules 02–07, e.g. 04-Q01/Q05/Q12): a fixed-rows table
  leaks or distorts the "which groups survive?" skill. The mandated
  encoding (the bank's own 04-Q03 shape) is **one row per candidate key**,
  value blanks with a pool that includes `does not appear` plus numeric
  distractors — auto-gradable, keeps the vanish question live. This
  converts free construction into recognition (mildly easier); where the
  label set itself is open (08-Q02d), use a `text` part instead. The spec
  mandates exactly these two encodings so the content agent never
  improvises a third.
- Blanks templates leak structure (line count of ordered output); tolerable
  since prompts state it — spec notes the exception (items where the count
  IS the point get re-authored).

## 3. Domain model

A question is: student-facing **prompt** (markdown; GFM tables + fenced code
— `react-markdown` + `remark-gfm` already in the app) + ordered **parts**.
Each part carries its own answer state. Answer-key material lives in a
separate structure, never inside the part config.

```ts
// web/src/lib/quiz/parts.ts — the new registry (replaces questionTypes.ts)

type PartConfig =                     // student-safe; stored in questions.parts
  | { id; kind: "choice"; prompt?; options: { id; text }[] }
  | { id; kind: "multi_select"; prompt?; options: Choice[]; select_count: number | null }
  | { id; kind: "table"; prompt?; columns: { header; align? }[];
      rows: Cell[][];                 // Cell = { text } | { blank: blankId }
      pool?: string[] }               // matching / adjudication option pool
  | { id; kind: "blanks"; prompt?; template: string;   // "{{b1}}" placeholders
      language?: string }             // "python" | "text" | … (fenced-code vs prose)
  | { id; kind: "text"; prompt?; min_chars?: number }  // default 40
  | { id; kind: "code"; prompt?; starter?: string; inputs?: string;
      min_chars?: number }            // default 40

// Accept: strict by default — case-sensitive, quote-preserving; only
// surrounding backticks are stripped and whitespace trimmed/collapsed.
// Relaxations are per-accept opt-in. (Python course: `'abc'` ≠ `abc`,
// `True` ≠ `true`, `6` ≠ `6.0` — global folding would mis-grade the
// flagship value/type grids.)
type Accept = string | string[] | { equals: string[]; ci?: boolean; strip_quotes?: boolean }

type PartKey =                        // reveal-only; stored in questions.answer_key
  ({ kind: "choice"; correct: optionId;
     explanations: Record<optionId, string> }          // REQUIRED, full coverage
 | { kind: "multi_select"; correct: optionId[];
     explanations: Record<optionId, string> }          // REQUIRED, full coverage
 | { kind: "table" | "blanks"; blanks: Record<blankId, Accept> }
 | { kind: "text" | "code"; model_answer: string })
 & { explanation?: string }           // per-part walkthrough, reveal-only
type AnswerKey = { parts: Record<partId, PartKey>; explanation?: string }

type PartAnswer =                     // per-part student answer, in attempt_items.answers
  choice → string · multi_select → string[] ·
  table/blanks → Record<blankId, string> · text/code → string
```

**Part-kind registry** (`PART_KINDS`): one spec per kind. A future kind
(ordering, numeric-with-tolerance, hotspot…) is ONE entry + one input
component + one reveal component + a schema-enum addition — no student-data
schema change (per-part *rubrics*, if ever wanted, WOULD be an authoring
change; the current rubric is question-level).

```ts
interface PartKindSpec {
  label: string;
  parseAnswer(raw: unknown, cfg): PartAnswer | null;   // validate + size-cap a draft
  isAnswered(ans: PartAnswer | null, cfg): boolean;    // commit gate ("attempted")
  grade?(ans, key): PartGrade;        // present ⇔ auto-graded kind
  clientConfig(cfg): ClientPartConfig;                 // NEVER receives PartKey
  renderMd(cfg, key?, ans?): string;  // download/export markdown (per-kind seam)
  reveal(cfg, key, gradedResult): PartReveal;
}
```

`auto` is derived from `grade` presence (no redundant flag). **The
pre-commit path cannot name key material**: `clientConfig(cfg)` takes config
only — the v1 signature `clientConfig(cfg, key)` was rejected in review as
abandoning the repo's structural-unreachability pattern. The one field that
used to need the key (`min_answer_chars` derived from ideal-answer length)
is now **authored** `min_chars` with a default — no derivation, no seam.

**Auto-grade normalization** (table/blanks cells): trim → collapse internal
whitespace → strip surrounding backticks. Compare against `Accept`
(alternates listed liberally; `ci`/`strip_quotes` opt-in per accept).
Table/blanks grade per-cell (marks in the reveal); part correct = all cells
correct. `choice`/`multi_select` compare ids / id-sets exactly. Empty-string
accepts are invalid (seeder-rejected).

**Derived question facets** (no stored `type` column):
`isAutoOnly(parts)`, `hasAsyncEval(parts)` (any text/code part),
`isCoding(parts)` (any code part). UI pill, display grouping, and export
labels derive from parts. Note: this removes the DB check-constraint
backstop — jsonb has no DB-level kind enforcement; the seeder + JSON Schema
are the only write-time gate. Acceptable because questions are exclusively
file-seeded; recorded here as a known trade.

**Vocabulary vs the in-class tool**: icw's field model (`type`/`label`
jsonb fields) is the same idea, simpler. Converging now would force the
shared registry into `core/` (layers.test.ts forbids quiz↔class imports) —
a second refactor stapled to this one, rejected. Convergence target
recorded: later, a `core/`-hosted parts registry; icw adopts `kind` then.

## 4. Grading

- **Commit (sync)**: every auto part is graded server-side →
  `attempt_items.part_correct` jsonb `{partId: {correct: bool, cells?: {blankId: bool}}}`;
  `is_correct` = AND over auto parts, null if none. **Semantics renamed for
  humans**: every instructor surface presents `auto_parts_correct /
  auto_parts_total` (+ `has_open_parts`); a bare "Correct" badge appears
  only for auto-only questions. (Review finding: a hybrid item with a
  perfect table and a wrong justification must not read "Correct" in the
  dossier/exports.)
- **Commit gate — soft-complete (deliberate product decision)**: an item
  commits when every part is *attempted*: choice selected; multi_select
  ≥1 selected (missing picks grade wrong via set-equality); table/blanks
  ≥1 cell filled; text/code ≥ `min_chars`. Unfilled cells grade
  incorrect; the UI warns "N cells empty" before commit. Rationale: the
  reveal is the learning payoff — a student stuck on one cell of a
  12-cell trace must not be locked out of it. (v1's every-cell hard gate
  rejected in review; multi_select softened for the same reason in the
  verification pass.) The one deliberate asymmetry: text/code keep the
  hard `min_chars` gate — it protects AI-eval quality, and a too-short
  answer is an engagement failure, not a stuck cell. **Empty-cell
  convention**: the client omits empty entries from `answers`; a missing
  or empty-string blankId is "unanswered" — grades incorrect and counts
  in the pre-commit warning. Deterministic on both sides.
- **Async AI eval**: unchanged pipeline (evaluateItem → poll → eval_cache),
  one eval per question covering all open parts. The eval payload includes
  **all parts' answers** — auto parts with their correctness — because bank
  rubrics grade the pair (a justification is ungradable without the chosen
  verdict; review M5). Feedback remains markdown-only, no numeric grade.
  Auto-only questions never call the LLM.
- **Prompt-injection posture (restated as invariant, not assumed)**: ALL
  instructor content (question prompt, every part sub-prompt, every model
  answer, rubric) precedes ALL student text; student answers — including
  auto parts' answers passed as context, which are student text, never
  instructor content — are grouped last, each under a part-tagged marker; `CLOSING_INSTRUCTION` stays
  terminal; `sanitizeStudentAnswer`'s marker regex is extended to the full
  new marker set including suffixed forms (`[STUDENT ANSWER part a]`);
  `containsRubricLeak` output-scrub retained.
- **Canonical hashing**: one exported `openAnswersHash(answers)` — sha256
  of canonical JSON (sorted partIds, per-part normalized answers) — used
  identically by evaluateItem, forceReevaluate, and eval_cache (naive
  concatenation is collision-prone and order-sensitive; review).
  `promptVersion` = hash over systemPrompt + question prompt + every part
  sub-prompt + every model answer + rubric.
- **Revision vs stored grades**: on upsert where `answer_key` changed, the
  seeder **re-grades committed items' auto parts** in the same transaction
  (deterministic, cheap); the reveal renders from stored `part_correct` —
  stored grades and displayed marks can never disagree. (Review M4.)
- `scripts/answered.py` mirrors `isAnswered` via **shared JSON fixtures**
  (parts config + answers → expected verdict) consumed by both
  `parts.test.ts` and pytest — one source of truth, two runners; fixtures
  cover the `min_chars` boundaries. (Hand-maintained parallel case lists
  rejected in review as drift-certain.)

## 5. Storage

`questions` (rebuilt):

| column | notes |
|---|---|
| `id, module_id, source` | unchanged; `source` = bank id `NN-QNN`, upsert key `(module_id, source)` |
| `route` | text — bank Route/Group letter; selection stratum |
| `title` | student-facing, spoiler-free. Consumers: QuestionCard header, download/export headings, history + dossier listings |
| `prompt` | markdown |
| `parts` | jsonb `PartConfig[]` — student-safe |
| `answer_key` | jsonb `AnswerKey` — **REVEAL_ONLY** |
| `rubric` | text, null unless open parts — **NEVER_CLIENT** (stays a separate column precisely so the reveal path cannot name it) |

Dropped: `type` (+ check constraint), `choices`, `correct_choice`,
`explanation`, `choice_explanations`, `ideal_answer`, `topic`,
`topic_group`, `difficulty`, `inputs`. Index `questions_stratum_idx` →
`(module_id, route)`.

`attempt_items`: `answer_text`/`selected_choice` → `answers` jsonb; add
`part_correct` jsonb; `is_correct` (see §4 semantics), `ai_evaluation`/
`ai_model`/`ai_evaluated_at`, `order_index`, commit flags unchanged.

`modules`: `blueprint` → `draws` jsonb `[{route, count}]` + `route_labels`
jsonb. **`required_count` is KEPT as a seeder-computed column** (= Σ count)
— five consumers including SQL views read it; deriving from jsonb in SQL is
gratuitous (v1's drop rejected in review).

**Migration `db/migrations/202613_parts_model.sql`** must additionally:
**drop and rebuild the `export_responses` view** (it selects ten dropped
columns — Postgres refuses the column drops otherwise; precedent:
`202608_practice_v2.sql`) over `parts`/`answer_key`/`answers`/
`part_correct`/`route`; truncate `questions`/`attempts`/`attempt_items`/
`eval_cache` (clean slate, nothing live); RLS re-checked via
`scripts/check_rls.py`; `db/schema.sql` + `docs/DATA_MODEL.md` updated.

### Strip tiers + runtime guards (hardened per security review)

- `NEVER_CLIENT = ["rubric"]`, `REVEAL_ONLY = ["answer_key"]`.
- **Type-level**: `clientConfig` cannot receive `PartKey` (§3);
  `AnswerKey`/`PartKey` have no `rubric` field.
- **`assertStudentSafeParts(parts)`** — per-kind **allowlist** walk over
  the `parts` column (choice: `id,kind,prompt,options[].{id,text}`; …),
  throwing on any unknown key. Called in `toClientQuestion` on every read.
  This is the app-side defense against **seeder residue**: the authoring
  format nests keys inside parts, the seeder splits them, and a seeder bug
  must be caught at serve time, not shipped.
- **`assertNoAnswerKeyPreCommit(payload)`** — banned-key deep walk
  (`answer_key, key, correct, model_answer, blanks, accept, explanation,
  explanations, rubric`) over any item with `reveal === null`, wired next
  to `assertNoNeverClient` in the attempt/response/commit/evaluation/
  history/download routes. `assertNoNeverClient` itself unchanged.
- **Sentinel-fixture test** (strip.test.ts): a question with unique secret
  strings planted in every key slot; assert the serialized pre-commit
  payload contains no sentinel (value scan, not just key-name scan).
- Seeder hard-fails if reserved key names remain in the split `parts`.
- Student routes' select lists include `answer_key` only on the reveal
  path and **never** `rubric` (as `attempt.ts` does today).

### API / draft protocol

- Draft body: **partial map** `{answers: {partId: value | null}}`, merged
  per-part server-side (two tabs no longer clobber whole-item state).
- `parseAnswer` rejection matrix: unknown partId → 400 `bad_part`; wrong
  shape per kind; non-option choice/multi_select ids; duplicate ids;
  select count > |options|; non-string leaves; oversized values.
- **Size caps**: text/code ≤ 20k chars; table/blank cell ≤ 500;
  multi_select ≤ |options|; route-level total body cap ~100KB → 400.
  (Unbounded jsonb answers = DoS + LLM-cost amplification; review.)

## 6. Authoring format + handoff

One file per module, `data/quiz-NN.json` (replaces blueprint json + mcqs
json + `data/banks/*.md`):

```json
{
  "slug": "quiz-01", "quiz_number": 1, "label": "…", "description": "…",
  "draws": [{ "route": "A", "count": 2 }, { "route": "B", "count": 1 }],
  "route_labels": { "A": "Trace plain Python" },
  "questions": [{
    "source": "01-Q04",
    "route": "A",
    "title": "Value and type after precedence and conversion",
    "prompt": "```python\n…\n```\nGive the exact value and type of each name.",
    "parts": [{
      "id": "a", "kind": "table",
      "columns": [{ "header": "Name" }, { "header": "Exact value", "align": "right" }, { "header": "Type" }],
      "rows": [[{ "text": "`a`" }, { "blank": "a_val" }, { "blank": "a_type" }], …],
      "key": { "blanks": { "a_val": "10", "a_type": ["int", "`int`"] } },
      "explanation": "`g(3)` returns 6, then 6 + 4 …"
    }],
    "rubric": null
  }]
}
```

Authoring puts `key`/`explanation` inline per part (natural to generate);
the seeder splits them into `parts` (config only) vs `answer_key`.

- `data/quiz.schema.json` — JSON Schema (2020-12); seeder validates first
  (python `jsonschema`), then semantic checks. TS test pins `PART_KINDS`
  keys == the schema's kind enum.
- `docs/QUIZ_BANK_SPEC.md` — self-contained contract for a repo-blind
  content agent. **Table of contents fixed by review** (§6-TOC below).

**Seeder semantic checks** (expanded per review — each one is a failure
mode a generating LLM will actually hit):

1. Part ids unique per question; blank ids unique per part (scope: per
   part — matches the `PartAnswer` shape).
2. Key↔blank matching BOTH directions: every key entry references an
   existing blank; every `{{bN}}` placeholder keyed and vice versa;
   placeholder-syntax lint (`{{ b1 }}`, `{b1}` are the classic errors).
3. `table`: every row's cell count == `columns.length`.
4. `choice`: key ∈ options; `explanations` required with full option
   coverage. `multi_select`: `correct` ⊆ option ids, non-empty;
   `select_count` non-null ⇒ == `len(correct)` (else a fully-correct
   answer is uncommittable); `explanations` required full-coverage.
5. Pool-matching parts: each blank's Accept is a **single string exactly
   equal to a pool member** (alternates would make unused-pool reveal
   uncomputable); warn when pool size == blank count (no distractors).
6. Accepts non-empty; numeric-accept lint (warn when an accept parses as a
   number and its trailing-zero variant is missing).
7. `rubric` present iff open parts; `title` required, non-empty,
   spoiler-heuristic warn (word list seeded from the bank's own catalog
   labels: "(No)", "(Yes)", "Flawed", "Wrong boundary", "vanished", …).
8. Draws satisfiable per route; `route_labels` covers every route present;
   warn on routes with <2 questions (variety successor to the old stratum
   warning). Practice-only routes (0 draws) are legal.
9. `code` parts: `ast.parse()` the `starter`/`inputs` snippets (they are
   now hand-authored; a syntax error is a student-facing broken copy cell).
10. Markdown lint on prompt/part prompts: balanced fence count (odd ```
    count is the classic LLM-in-JSON failure).
11. Duplicate `source` ids per file; `source` prefix matches
    `quiz_number`.
12. Reserved-key residue in split `parts` (see §5 guards) — hard fail.
13. Warn when DB rows exist for the module whose route is absent from the
    file's draws (stale-content tripwire; see §10 cutover).
14. Part/blank/option ids must not collide with the
    `assertNoAnswerKeyPreCommit` banned-key list (`key`, `correct`,
    `blanks`, `model_answer`, `accept`, `explanation`, `explanations`,
    `answer_key`, `rubric`) — hard fail. Author-chosen ids appear as map
    keys in `answers`/`part_correct`; a collision would validate cleanly
    yet throw at serve time (verification pass).

**Eval-cache invalidation, restated over the new columns** (v1's "as
today" was rejected — three of the four compared columns no longer exist):
any change to `(prompt, parts, answer_key, rubric)` deletes the question's
`eval_cache` rows. Over-invalidation is cheap; auto-only questions have no
cache rows. Code-part `starter`/`inputs` live inside `parts`, so the
whole-jsonb compare covers what the old `inputs` column did. `answer_key`
change additionally re-grades committed auto parts (§4).

### §6-TOC — QUIZ_BANK_SPEC.md required contents

1. What you are producing (envelope, consumption model, why keys are
   reveal-only).
2. The question object (`source` format + same-source revision rule;
   `route`; spoiler-free `title` with good/bad examples; prompt markdown
   contract incl. where "Given:" API glosses go — always before options;
   `rubric` and what the AI grader sees).
3. The six part kinds, one section each (config/key/explanations, commit
   gate, grading, reveal incl. unused-pool derivation; the hard rule that
   given cells must never restate a blank's answer — unlintable, stated
   loudly).
4. Normalization & Accept semantics (the exact strict-default algorithm —
   case-sensitive, quote-preserving, backtick-strip only — with per-Accept
   `ci`/`strip_quotes` opt-ins; consequence: quoting CAN encode types, so
   string-valued blanks must either list quoted and unquoted alternates
   (`["'abc'", "\"abc\"", "abc"]` when quoting is not the point) or opt in
   `strip_quotes`, and value/type distinctions still preferentially ride
   the Type column; the liberal-alternates checklist — decimals, fractions
   like "1/3" listed exhaustively, backticked types, TypeError-cell
   convention: canonical `n/a` with alternates `—`, `error`).
5. Shape → parts recipes for families A–U, incl. the four canonical
   transformations (write-the-exact-Series → candidate rows + pool;
   verdict + why → choice + text; ordered output → blanks
   `language:"text"`; recover-the-missing-piece → choice + text). Subpart
   lettering (a)/(b)/(c) lives in part prompts.
6. Worked examples: one complete valid JSON question per family, the
   review-fixed set (01-Q06, 01-Q05, 01-Q04, 01-Q11, 01-Q08, 01-Q01,
   04-Q22, 04-Q10, 05-Q01, 05-Q13, 05-Q18, 08-Q01, 01-Q24, + one each of
   R/S/T/U from the pacing exemplars), each shown as bank-text → JSON.
7. Writing markdown inside JSON (escaping, fence balancing, why table
   parts are structured JSON, not markdown tables).
8. Routes and draws (satisfiability, practice-only routes, ≥2-per-route
   guideline).
9. AI-graded parts (model_answer requirements; rubric authoring; grader
   sees auto parts' answers too; `min_chars` — author LOW values (1–10)
   for one-line justification parts, the default 40 is for open specs and
   would reject legitimate short answers like "contacted"; code
   `starter`/`inputs` contract — runnable, self-contained, imports
   included).
10. How your file is validated (schema + the 13 semantic checks with
    exact error text).
11. Common failure modes / do-not list (LLM-specific traps from review).
12. Appendix: the JSON Schema verbatim + glossary.

## 7. Selection / practice-more (behavior preserved)

`buildPoolOrder` keeps its contract — homework picks first
(`order_index < required_count`), full remaining bank appended, persisted
once — with the stratum changed: `selectQuestions(draws, pool)` picks
`count` random questions per `route` (no widening; the seeder guarantees
satisfiability). Display order: within homework and within the rest, group
by route (A, B, …), shuffle within route. `QuestionMeta` = `{id, route}`.
Pool-exhausted → the existing `GenerateMore` card (prompt touched up for
the new shapes).

## 8. UI

- `QuestionCard`: `title` heading + prompt (markdown), then parts in order;
  each part dispatches on kind to `parts/<Kind>Part.tsx` (input) or its
  reveal counterpart.
- New components under `web/src/components/quiz/parts/`: `ChoicePart`,
  `MultiSelectPart` (checkboxes + "choose N"), `TablePart` (given cells
  static, blank cells inputs; per-cell select when `pool` present; grid
  scrolls horizontally in its own container on narrow screens),
  `BlanksPart` (template with inline inputs), `TextPart`, `CodePart`
  (existing `CodeAnswer` + `InputsBox`).
- Reveal per part: auto parts show per-cell/option ✓/✗ from **stored**
  `part_correct` + expected values + per-part `explanation` + per-option
  `explanations`; open parts show `model_answer` + the shared AI feedback
  block. `answer_key.explanation` renders as the closing walkthrough.
  Matching parts derive "unused: …" from pool − assigned.
- **History surfaces are in scope** (missed in v1): `me/MePage.tsx` and
  `admin/StudentDossier.tsx` currently branch on `q.type` and read the
  dropped answer columns — both re-render via the SAME per-kind reveal
  components (no parallel switches), and their routes/tests
  (`/api/quiz/history`, `/api/admin/student/[id]`) update to the new
  `ClientItem` shape. Dossier/Me badges use §4's
  `auto_parts_correct/auto_total` presentation.
- Draft autosave: debounced partial `{answers: {partId: value}}` (§5
  protocol).
- `download.ts` renders via the registry's per-kind `renderMd` seam (no
  hand-rolled switch).

## 9. Offline pipeline (rewritten, not just seeder)

- `scripts/seed_questions.py` — new-format ingest: schema validation,
  §6 semantic checks, key-split, upsert on `(module_id, source)`,
  `required_count` computation, eval-cache invalidation + auto-part
  re-grade (§4), stale-route warning. Keeps `--dry-run` and `--all`
  (discovery re-keyed on the `"questions"` envelope key, since `data/`
  also holds instructors/sections files).
- **`scripts/pull_responses.py` + `scripts/export_grades.py` — rewritten**
  (missed in v1; both read dropped columns at SQL level and are
  professor-facing). Export semantics: per-part rendering via part kind;
  grades CSV replaces `mcq_pct` with `auto_parts_correct` /
  `auto_parts_total` (+ open-part answered counts). Fixture tests added.
- `scripts/answered.py` — shared-fixture mirror (§4).
- Deleted **at cutover, not before** (they are converter inputs):
  `scripts/parsers.py`, `data/banks/`, `data/mcqs-quiz-NN.json`,
  `scripts/enrich_mcq_explanations.py` (per-option explanations are now a
  REQUIRED authored field — the enrich path's job moves to the content
  agent), `data/_module-template.json`, `scripts/convert_legacy_bank.py`
  itself.

## 10. Migration & rollout

1. Land schema migration + code + spec together (nothing live).
2. **Converter** (`scripts/convert_legacy_bank.py`, one-off): legacy
   `mcqs-quiz-NN.json` → single-`choice`-part questions; md-bank R1/R2 →
   single `text`/`code`-part questions; synthetic routes `MCQ`/`R1`/`R2`;
   draws derived from old blueprints; legacy `source` ids preserved.
   Untitled legacy MCQs get synthesized titles (first prompt line,
   markdown-stripped, truncated). **Existing DB `choice_explanations` are
   snapshotted pre-truncate** and folded into the converted files
   (they exist only in the DB; the truncate would destroy them and the
   enrich tool is being retired — review M1). Snapshots are not
   guaranteed full-coverage (enrich stored partial mappings; some rows
   are NULL) — **fill rule**: the legacy `explanation` becomes the
   correct option's entry, uncovered distractors get a generic stub
   ("Not the answer — see the explanation for the correct choice."), so
   converted files pass check 4 unmodified (verification pass).
3. **Hand-convert the QA slice** of the real bank (modules 01–08, ~2
   questions per part kind incl. matching-pool, candidate-key-Series, and
   multi-part hybrids) — the rendering-QA fixtures and the spec's worked
   proof.
4. Seed, deploy preview, verify every part kind live in Chrome (incl.
   narrow-viewport table scroll), then prod.
5. **Cutover when the real bank lands** (converted content does NOT
   upsert-away — sources are disjoint (`MCQ-*`/`R1-*` vs `NN-QNN`), and
   never-prune would make stale placeholders permanent, served forever by
   practice-more; review M2): while no real attempts exist, delete
   `route in ('MCQ','R1','R2')` per module (or re-truncate) before the
   first real seed — purge keys on the converter's synthetic **routes**
   (which the converter itself controls), not on legacy source-id
   prefixes (which are not uniformly prefixed; verification pass). The §6
   stale-route warning is the tripwire. From the first
   real seed onward, the never-prune + same-source revision rules apply.

## 11. Testing

- `parts.test.ts` — per kind: parseAnswer accept/reject matrix incl.
  oversize; grade normalization table incl. `'abc'` vs `abc`, `True` vs
  `true`, `None` vs `none`, `4.5`/`4.50` alternates, `6` vs `6.0`
  must-differ; `isAnswered` boundaries incl. min_chars edges; clientConfig
  leak-freedom (sentinel); type-level `PartKey`-unreachable-from-
  `clientConfig` assertion.
- `strip.test.ts` — sentinel fixture (§5); `assertStudentSafeParts` throw
  cases; `assertNoAnswerKeyPreCommit`; reveal-only-after-commit; rubric
  never; guards proven with a planted-`answer_key` fixture at the route
  level (today's attempt route test mocks the lib — give the guard a real
  payload to bite).
- `selection.test.ts` — route draws, homework-first pool order,
  determinism-by-persistence.
- `attempt.test.ts` — soft-complete gate per kind; `part_correct` written;
  `is_correct` AND/null; auto-only never triggers eval; partial-draft
  merge; re-commit idempotence; revision → re-grade behavior.
- `llm.test.ts` — `openAnswersHash` delimiter-collision
  (`{a:"ab",b:"c"}` ≠ `{a:"a",b:"bc"}`) + order-independence; buildMessages
  student-text-last layout; sanitizer covers the new marker set;
  promptVersion sensitivity to every ingredient.
- Component tests — one render+interaction per part component; QuestionCard
  multi-part commit; MePage/StudentDossier render parts-era history.
- Route tests — response rejects oversize/unknown-part/wrong-shape;
  history + admin-student routes in the new shape.
- Scripts — schema-validation fixtures (every kind + every semantic error);
  key-split correctness (reserved-key residue); converter round-trip;
  answered.py shared fixtures; pull_responses/export_grades fixture tests;
  eval-invalidation + re-grade.
- Registry↔schema pin — `PART_KINDS` keys == schema kind enum.

## 12. Risks / notes

- Candidate-key transformation mildly lowers difficulty of
  write-the-Series items (recognition vs construction) — accepted trade
  for auto-grading; the paper quiz still tests free construction.
- Normalization strictness will surface real-world near-misses; spec tells
  authors to list alternates liberally; revisit after first student use.
- Hybrid questions still cost one LLM call each; auto parts buy instant
  partial feedback, not eval savings.
- Same-source revision can orphan in-flight draft partIds (stale draft
  state pre-commit) — accepted; the soft-complete gate keeps such items
  committable.
- The in-class tool keeps its own field model; convergence deferred with
  rationale + target recorded (§3).
