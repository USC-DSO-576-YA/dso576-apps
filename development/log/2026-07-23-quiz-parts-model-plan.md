# 2026-07-23 — Practice quiz: parts-based question model (design plan)

Status: **DESIGN — under review**. Implementation has not started.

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
  at it and generates seed-ready per-module JSON.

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

R, T, U need **no new machinery** — they are prompt content (a diff, a
contract, check output) plus text/code parts. That all 21 observed shapes
land in six kinds, four of them auto-gradable, is the evidence this is the
right abstraction.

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
      language?: string }             // fenced-code vs prose rendering
  | { id; kind: "text"; prompt?; min_chars?: number }
  | { id; kind: "code"; prompt?; starter?: string; inputs?: string }

type PartKey =                        // reveal-only; stored in questions.answer_key
  | { kind: "choice"; correct: optionId; explanations?: Record<optionId, string> }
  | { kind: "multi_select"; correct: optionId[] }
  | { kind: "table" | "blanks"; blanks: Record<blankId, Accept> }  // Accept = string | string[]
  | { kind: "text" | "code"; model_answer: string }
type AnswerKey = { parts: Record<partId, PartKey>; explanation?: string }

type PartAnswer =                     // per-part student answer, in attempt_items.answers
  choice → string · multi_select → string[] ·
  table/blanks → Record<blankId, string> · text/code → string
```

**Part-kind registry** (`PART_KINDS`): one spec per kind, same philosophy as
today's `QUESTION_TYPES` — everything kind-specific lives in the spec so a
future kind (ordering, numeric, hotspot…) is ONE entry + one input component
+ one reveal component + a schema addition:

```ts
interface PartKindSpec {
  label: string;
  auto: boolean;                      // auto-graded at commit vs AI-evaluated
  parseAnswer(raw: unknown, cfg): PartAnswer | null;   // validate a draft
  isAnswered(ans: PartAnswer | null, cfg): boolean;    // commit gate
  grade?(ans, key): boolean;          // auto kinds only
  clientConfig(cfg, key): ClientPartConfig;            // derived fields (e.g. min_chars)
  reveal(cfg, key, ans): PartReveal;  // per-part reveal payload
}
```

**Auto-grade normalization** (table/blanks cells): trim → collapse internal
whitespace → strip surrounding backticks/quotes → case-insensitive compare;
`Accept` may list alternates (`["4.5", "4.50"]`). Table grade = every blank
correct (per-cell marks in the reveal). `choice`/`multi_select` compare
ids / id-sets exactly.

**Derived question facets** (no stored `type` column):
`isAutoOnly(parts)` (no text/code part), `hasAsyncEval(parts)` (any
text/code part), `isCoding(parts)` (any code part). The UI pill and display
grouping derive from parts; `topic_group`-driven `is_coding` dies.

## 4. Grading

- **Commit (sync)**: every auto part is graded server-side →
  `attempt_items.part_correct` (`{partId: bool}`); `is_correct` = AND of
  auto parts (null if the question has none). Existing MCQ semantics are the
  single-`choice`-part special case.
- **Async AI eval**: unchanged pipeline (evaluateItem → poll → eval_cache),
  now **one eval per question covering all its open parts** — the grading
  prompt receives the question prompt, each open part's sub-prompt, the
  student's answers, the model answers, and the question-level `rubric`.
  `eval_cache.answer_hash` = hash of the normalized open-part answers;
  `promptVersion` fingerprint extends over parts + rubric. Feedback remains
  markdown-only, no numeric grade. Auto-only questions never call the LLM.
- **Commit gate**: an item is answered iff **every part** `isAnswered` —
  choice selected; multi_select has exactly `select_count` (or ≥1 if null);
  every table/blank cell non-empty; text/code ≥ min_chars.
  `scripts/answered.py` mirrors this (kept in sync by test, as today).

## 5. Storage

`questions` (rebuilt):

| column | notes |
|---|---|
| `id, module_id, source` | unchanged; `source` = bank id `NN-QNN`, upsert key `(module_id, source)` |
| `route` | text — bank Route/Group letter; selection stratum |
| `title` | student-facing, spoiler-free (bank "catalog titles" are stripped at authoring) |
| `prompt` | markdown |
| `parts` | jsonb `PartConfig[]` — student-safe |
| `answer_key` | jsonb `AnswerKey` — **REVEAL_ONLY** |
| `rubric` | text, null unless open parts — **NEVER_CLIENT** |

Dropped: `type` (+ check constraint), `choices`, `correct_choice`,
`explanation`, `choice_explanations`, `ideal_answer`, `topic`,
`topic_group`, `difficulty`, `inputs`.

`attempt_items`: `answer_text`/`selected_choice` → `answers` jsonb; add
`part_correct` jsonb; `is_correct`, `ai_evaluation`/`ai_model`/
`ai_evaluated_at`, `order_index`, commit flags unchanged.

`modules`: `blueprint` → `draws` jsonb `[{route, count}]` (+ optional
`route_labels` `{A: "Trace plain Python"}` for UI section headers);
`required_count` dropped — derived as Σ count.

**Strip tiers survive intact**: `NEVER_CLIENT = ["rubric"]`,
`REVEAL_ONLY = ["answer_key"]`. `toClientQuestion` ships
`prompt` + per-part `clientConfig` (derived numbers like `min_chars` only);
`buildReveal` merges per-part reveals from the registry; `answer_key` is
structurally unreachable pre-commit (same RevealSource-style typing trick);
`assertNoNeverClient` unchanged. Tests port over.

Migration `db/migrations/202607_parts_model.sql`: alter `questions` +
`attempt_items` + `modules` as above and **truncate**
`questions/attempts/attempt_items/eval_cache` (no live content — clean
slate; the "never prune questions" invariant applies from first real seed
onward). RLS re-checked via `scripts/check_rls.py`; `db/schema.sql` +
`docs/DATA_MODEL.md` updated to match.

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
the **seeder splits** them into `parts` (config only) vs `answer_key` at
import — the DB separation is a seeder concern, not an authoring concern.

- `data/quiz.schema.json` — JSON Schema (2020-12) for the file; the seeder
  validates against it (python `jsonschema`) before semantic checks. A TS
  test pins `PART_KINDS` keys == the schema's kind enum, so registry and
  schema cannot drift.
- `docs/QUIZ_BANK_SPEC.md` — the **self-contained handoff contract** for the
  content agent: field-by-field rules, normalization/Accept semantics, one
  worked JSON example for every bank format family (A–U), the
  spoiler-free-title rule, route/draw rules, and "how your file is
  validated" (exact seeder error behavior). Written so an agent that has
  never seen this repo can produce a valid file.
- Seeder semantic checks: unique part/blank ids; choice keys ∈ options;
  `select_count` ≤ |options|; every blank keyed; rubric present iff open
  parts; draws satisfiable per route; title contains no verdict spoilers
  (heuristic warn). Content changes invalidate `eval_cache` (as today).

## 7. Selection / practice-more (behavior preserved)

`buildPoolOrder` keeps its contract — homework picks first
(`order_index < required`), full remaining bank appended, persisted once —
with the stratum changed: `selectQuestions(draws, pool)` picks `count`
random questions per `route` (no widening; the seeder guarantees
satisfiability). Display order: within homework and within the rest, group
by route (A, B, …) and shuffle within route. `QuestionMeta` becomes
`{id, route}`. Pool-exhausted → the existing `GenerateMore` card (its
generated-question prompt gets a light touch-up to mention the new shapes).

## 8. UI

- `QuestionCard` renders `prompt` (markdown), then parts in order; each part
  dispatches on kind to `parts/<Kind>Part.tsx` (input mode) or its reveal.
- New components under `web/src/components/quiz/parts/`: `ChoicePart`
  (today's radiogroup), `MultiSelectPart` (checkboxes + "choose N" count),
  `TablePart` (grid; given cells static, blank cells inputs; pool rendered
  as per-cell select when present), `BlanksPart` (template rendered with
  inline inputs inside the code/prose), `TextPart` (textarea),
  `CodePart` (existing `CodeAnswer` + `InputsBox`).
- Reveal per part: auto parts show ✓/✗ per cell/option + expected values +
  part explanation; open parts show the model answer + the shared AI
  feedback block (one per question, as today). `answer_key.explanation`
  renders as the closing walkthrough.
- Draft autosave: one debounced `{answers: {partId: value}}` body to
  `/api/quiz/response`; server validates via `parseAnswer` per part.
- `download.ts` (markdown export) renders parts + reveals in the new shapes.

## 9. What gets deleted

`questionTypes.ts` (superseded by `parts.ts`), difficulty +
topic-group-based selection, `scripts/parsers.py` (md-bank parsing),
`scripts/enrich_mcq_explanations.py` (choice explanations are now authored),
`data/banks/`, `data/mcqs-quiz-NN.json`, `data/_module-template.json`
(superseded by the schema + spec), and the widening logic in selection.

## 10. Migration & rollout

1. Land schema migration + code + spec together (nothing live).
2. **Converter script** (one-off, `scripts/convert_legacy_bank.py`): maps
   current `mcqs-quiz-NN.json` → single-`choice`-part questions and md-bank
   R1/R2 items → single `text`/`code`-part questions, assigning synthetic
   routes (`MCQ`/`R1`/`R2`) and draws derived from the old blueprints — so
   all 13 modules stay populated in the new format until the real bank
   lands. Existing `source` ids preserved.
3. **Hand-convert a representative slice** of the real bank (modules 01–08,
   ~2 questions per part kind incl. matching-pool and multi-part items) into
   the new `data/quiz-NN.json` files alongside converted legacy content —
   these are the rendering-QA fixtures and the worked proof of the spec.
4. Seed, deploy preview, verify every part kind live in Chrome, then prod.
5. When the content agent delivers final files: same filenames, same
   `source` ids where items carry over → seeding is an idempotent upsert;
   student history (once real) survives revisions under the same source.

## 11. Testing

- `parts.test.ts` — per-kind: parseAnswer, isAnswered, grade (incl.
  normalization + alternates), clientConfig leak-freedom, reveal shape.
- `strip.test.ts` — ported: pre-commit payload contains no `answer_key`/
  `rubric` at any depth; reveal exposes keys only post-commit; rubric never.
- `selection.test.ts` — route draws, determinism-by-persistence, homework-
  first pool order.
- `attempt.test.ts` — commit gate over multi-part answers, part_correct,
  hybrid is_correct, async-eval trigger only for open parts.
- Component tests: one render + interaction test per part component;
  QuestionCard multi-part commit flow.
- `scripts/`: schema validation (fixtures: every kind + every semantic
  error), seeder split of key material, converter, answered.py sync test.
- Route tests: response/commit/evaluation bodies in the new shape;
  `assertNoNeverClient` still wired into every outbound payload.

## 12. Risks / notes

- **Table part on mobile** — grids need horizontal-scroll containment;
  QA'd in Chrome at narrow width.
- **Normalization strictness** — case-insensitive + alternates is a
  pedagogical judgment call; the spec tells authors to list alternates
  liberally. Revisit after first student use.
- **One AI eval per question** (not per part) keeps cost and the existing
  pipeline; if per-part feedback proves better, the registry seam allows it
  later without schema change.
- The in-class tool (`icw_questions`) keeps its own simpler field model —
  out of scope; converging them is a possible future refactor.
