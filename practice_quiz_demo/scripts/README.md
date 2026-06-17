# `scripts/` — offline Python toolchain

Instructor-side command-line tools, managed by [`uv`](https://docs.astral.sh/uv/).
They run from a laptop (never deployed) and connect **directly** to Supabase
Postgres via `DATABASE_URL` (which bypasses RLS). They handle seeding content,
minting access codes, pulling responses for grading, and drafting feedback emails.

> The end-to-end pipeline diagram and the "where to change X" runbook live in
> [`../OUTLINE.md`](../OUTLINE.md). Setup and the happy-path command sequence are
> in [`../README.md`](../README.md). This file is the **file-by-file reference**.

## Setup (once)

```bash
cd scripts
cp ../.env.example .env      # fill DATABASE_URL = postgresql+psycopg://...  (Session pooler)
uv sync                      # create the venv + install deps
```
`db.py` loads `.env` and normalizes the URL scheme to `postgresql+psycopg://`.
Use the Supabase **Session pooler** connection string (the direct connection is
IPv6-only and won't work on most laptops).

## Typical run order

Every tool takes `--module <slug>` (one module) or `--all` (every module). A
module's slug is the prefix of its `data/<slug>.json` file and the value carried
in the app URL (`?module=<slug>`).

```bash
uv run seed_questions.py --module week1 --app-link https://dso576-quiz-demo.vercel.app/?module=week1
uv run seed_roster.py    --module week1      # writes codes-week1.csv (email these)
# … students take the quiz …
uv run pull_responses.py --module week1      # out/week1/<student>.md  (with keys+rubric)
uv run export_grades.py  --module week1      # out/week1/responses.csv + summary.csv (MCQs auto-graded)
uv run seed_roster.py    --module <next>     # mint the NEXT module's codes BEFORE emailing
uv run grade_and_email.py --module week1     # out/week1/emails/<student>.md  (drafts)
```

**Adding a module is pure data:** drop `data/<slug>.json` (+ optional
`data/mcqs-<slug>.json`), then `uv run seed_questions.py --module <slug>` (or
`--all`). No code or frontend changes.

---

## Files

| File | What it does | How to run | ✎ Edit here to… |
|---|---|---|---|
| `db.py` | Shared DB plumbing: builds the SQLAlchemy engine from `DATABASE_URL`; loads `.env`. `get_engine()`. | (imported) | change DB connection handling. |
| `parsers.py` | Parses the two interview banks (Round 1 short-answer, Round 2 coding) and produces question rows. Also converts each coding problem's inputs into **runnable Python** (see below). | `uv run parsers.py <r1.md> <r2.md>` (self-test) | change how banks are parsed or how coding **inputs** become Python. |
| `seed_questions.py` | For a module slug, loads its sources (R1 + R2 banks + `data/mcqs-<slug>.json`, all overridable in the data file's `sources` block), upserts the module + its blueprint, **validates every blueprint slot's stratum** (fails loudly if short), upserts all questions. Idempotent (upsert on `(module_id, source)`). | `uv run seed_questions.py --module <slug> \| --all [--app-link URL]` | change seeding, blueprint validation, or the module record. |
| `seed_roster.py` | Reads `roster.csv`, upserts students, mints one unique access code per student for the module, writes `codes-<slug>.csv`. Idempotent (reuses existing codes). | `uv run seed_roster.py --module <slug> \| --all [--roster roster.csv]` | change roster handling or code minting. |
| `pull_responses.py` | Writes `out/<slug>/<student>.md` per student: questions + the student's answers **+ instructor-only ideal answers/rubrics/keys**. Instructor-side only — never shown to students. | `uv run pull_responses.py --module <slug> \| --all` | change the grading-context format. |
| `export_grades.py` | The easy "extract entries + grade" path. Writes `out/<slug>/responses.csv` (one row per student×question: prompt, student answer, key, **auto-computed `mcq_correct`**, ideal answer, rubric, blank `score`/`comment`) and `out/<slug>/summary.csv` (one row per student: submitted, answered/required, **auto `mcq_correct`/`mcq_total`/`mcq_pct`**, blank `sa_score`/`total`). MCQs auto-graded; short-answers left blank. Open in Excel / Sheets / pandas. | `uv run export_grades.py --module <slug> \| --all` | change the CSV columns or auto-grading. |
| `grade_and_email.py` | Drafts a personalized feedback email per student under `out/<slug>/emails/`. The **only** place correct answers are revealed; if the module config declares a `next` slug, it also embeds that module's code + link (no `next` ⇒ no next-module block). | `uv run grade_and_email.py --module <slug> \| --all [--mode api]` | change feedback generation. |
| `answered.py` | The single "answered" definition for the scripts. **Must stay identical to `web/src/lib/answered.ts`.** | (imported) | change what counts as answered — and mirror it in the web app. |
| `email_template.md` | The feedback-email template (`{PLACEHOLDERS}` filled by `grade_and_email.py`). | — | change email wording/structure. |
| `roster.csv` | Sample roster (`name,email`). | — | swap in the real class roster. |
| `test_answered.py` | Tests `answered.py`. | `uv run pytest` | — |

---

## How coding-question inputs become Python (`parsers.py`)

Coding problems (Round 2) state their example data as Markdown — tables, fenced
Python blocks, or inline literals. `_extract_inputs()` turns **all** of a
problem's referenced inputs into one **self-contained, runnable Python** snippet
stored in `questions.inputs`. The web app shows that snippet in a copyable box so
students can paste it into a local Python session to test.

Conversion rules (in `_extract_inputs` / `_table_to_df`):
- a Markdown table → `name = pd.DataFrame({...})` with per-column type inference;
- a fenced ```python block → kept verbatim if it self-assigns, else assigned to
  its nearest named marker;
- an inline `[...]`/`{...}` literal → `name = <literal>`;
- prefixed with `import pandas as pd` when any DataFrame is emitted.

Empty `inputs` ⇒ no box appears (e.g. all MCQs). When non-empty it contains
**every** input the problem references. Validate after changes:

```bash
uv run --with pandas python -c "import parsers, pathlib; \
[exec(q.inputs or '') for q in parsers.parse_round2(pathlib.Path('<r2.md>'))]"
```
(executes every generated snippet — any error means a bad conversion.)

---

## ⚠️ Things to know before editing

- **The interview banks live outside this repo.** The default banks point at
  `../../mock interviews/.../*.md` (see `DEFAULT_SOURCES` / `_resolve_bank` at the
  top of `seed_questions.py`). A module can override them in its data file's
  `sources` block. If you move the project, fix those paths.
- **Modules are fully data-driven.** `seed_questions.py` reads `data/<slug>.json`
  for whatever slug you pass to `--module` (or every `data/<slug>.json` with
  `--all`). The slug comes from the filename — a `<slug>.json` carries no week
  number. Optional keys: a `sources` block (round1/round2 banks + mcqs filename;
  defaults apply) and a `next` slug. Start from `data/_module-template.json`.
- **Keep `answered.py` ⇄ `answered.ts` in lockstep** — drift here silently
  desynchronizes the app's submit gate from instructor grading counts.
- **Re-seeding is safe** (idempotent upserts), but changing a module's blueprint
  does **not** alter attempts already in progress — reset those attempts to apply
  it (see [`../db/README.md`](../db/README.md)).

## Choosing the feedback LLM (Anthropic / OpenAI / OpenRouter / gateways / subscription)

`grade_and_email.py` can fill the feedback drafts two ways. You do **not** need an
Anthropic key — pick whichever fits the subscription or provider you already have.

**Mode (a), the default** — `uv run grade_and_email.py --module <slug>`. Writes a
per-student draft scaffold (the email template with `{PLACEHOLDERS}` + the
embedded grading context). **No API key.** Open the draft in any agent you have a
**subscription** for — Claude Code, or **OpenAI Codex CLI / ChatGPT** — and ask it
to fill the placeholders. This is the way to use a Codex/ChatGPT or Claude
subscription instead of a pay-per-token key.

**Mode (b)** — `--mode api`. Calls an LLM API directly. The provider is chosen by
the `LLM_PROVIDER` env var:

- `anthropic` (default): set `ANTHROPIC_API_KEY` (optional `ANTHROPIC_MODEL`,
  default `claude-opus-4-8`). Install: `uv sync --extra api`.
- `openai` (covers OpenAI, **OpenRouter**, **Vercel AI Gateway**, LiteLLM, and any
  OpenAI-compatible endpoint): set `LLM_API_KEY` (or `OPENAI_API_KEY`), optional
  `LLM_BASE_URL`, and `LLM_MODEL`. Install: `uv sync --extra openai`.

OpenRouter example:

```bash
export LLM_PROVIDER=openai
export LLM_API_KEY=sk-or-...
export LLM_BASE_URL=https://openrouter.ai/api/v1
export LLM_MODEL=anthropic/claude-3.5-sonnet   # or openai/gpt-4o, etc.
uv run grade_and_email.py --module week1 --mode api
```

Generic gateway (Vercel AI Gateway / LiteLLM / any OpenAI-compatible endpoint):

```bash
export LLM_PROVIDER=openai
export LLM_API_KEY=<your-gateway-key>
export LLM_BASE_URL=https://your-gateway.example.com/v1
export LLM_MODEL=openai/gpt-4o
uv run grade_and_email.py --module week1 --mode api
```

So to "replace the Anthropic key" you either (1) use mode (a) with your
Codex/ChatGPT or Claude subscription (no key), or (2) set `LLM_PROVIDER=openai`
with OpenRouter / a gateway / an OpenAI key.

## Environment

`DATABASE_URL` (required). For `grade_and_email.py --mode api`, set the variables
for your chosen `LLM_PROVIDER` (see the section above) and install the matching
extra (`uv sync --extra api` for Anthropic, `--extra openai` for OpenAI-compatible
providers). See [`../.env.example`](../.env.example).
