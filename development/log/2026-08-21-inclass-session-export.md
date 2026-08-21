# 2026-08-21 — Session-level in-class evidence export (issue #4)

Implemented `pull_responses.py --inclass-sessions` (dso576-apps issue #4): a
read-only, session-level export of in-class work for the private
participation-grading workflow (roll call + genuine-effort review + excusals),
which the cumulative `--participation` CSV cannot support.

## What was added

- `scripts/pull_responses.py`:
  - `is_effective_submission(submitted, session_closed)` — THE
    effective-submission rule factored out (explicit submit OR session closed;
    mirrors `effectiveSubmitted` in `web/src/lib/class/live.ts`). Now used by
    BOTH `compute_inclass_counts` (`--participation`) and the new export, so
    the two can never disagree.
  - `build_inclass_export` (pure) + `load_inclass_export` (read-only SQL) +
    `write_inclass_export` (file writer) + `pull_inclass_sessions`.
  - CLI: `--inclass-sessions` joins the mutually-exclusive mode group;
    `--out DIR` (default `scripts/out/inclass/`) targets e.g. a protected
    OneDrive folder; overwriting an existing `sessions.csv`/`responses.csv`
    is refused unless `--force`; `--dry-run` prints the plan with zero DB
    connections and zero file writes. `--out`/`--force` are rejected outside
    `--inclass-sessions`.

## Output shape (both UTF-8, deterministic ordering)

- `sessions.csv` — one row per in-class session in a REAL section:
  `session_id, section_id, session_date (Pacific), is_warmup, closed,
  question_slug, question_title, question_prompt, fields` (the open-time
  snapshot; `fields` as key-sorted JSON). `closed` is computed server-side
  exactly as in `load_inclass_counts` (`closed_at is not null or closes_at <
  now()`). `section_id` is the SESSION-TIME section — a later account move
  never rewrites the record (response rows carry no section at all).
- `responses.csv` — one row per EXISTING submission/draft:
  `session_id, handle, submitted, effective_submitted, responses` (JSON).
  No account×session cross-product — a missing submission stays an absent
  row; the private roster / `Roll Call.xlsx` decides who was expected.

Semantics: preview accounts excluded (join-side, `preview_owner is null`);
non-real-section sessions excluded (matching every offline export); WARM-UPS
RETAINED with `is_warmup=true` so downstream can audit the exclusion (the
cumulative export still excludes them from both sides). No name / email /
code / identity crosswalk — handle-keyed and date-only, per the FERPA plan.
Non-goals honored: no roll-call, excusal, partial-credit, or grade math
anywhere in this repo — the export is evidence only.

## Tests (pure fixtures, no DB — `scripts/test_pull_responses.py`)

The 4 submitted×closed effective cases; warm-up retained + flagged; preview
excluded; non-real section excluded; missing submission = absent row;
section-moved student (session-time section preserved, no section column on
responses); deterministic ordering + snapshot columns + UTF-8/non-ASCII JSON
cells; jsonb-as-string normalization; overwrite refusal + `--force`; dry-run
touches neither DB nor filesystem. `uv run pytest -q` → 256 passed;
`uv run ruff check .` clean; `cd web && npx tsc --noEmit && npx vitest run`
untouched and green.

## Prod smoke (read-only)

Dry run printed the plan with no DB connection. Real run to `/tmp/inclass-smoke`:
3 session rows (the 2026-07-30 `mon_wed` rehearsal sessions, one flagged
`is_warmup=true`, all `closed=true`, snapshots intact incl. multi-line quoted
prompts) and 0 response rows — correct: the only submissions in prod so far are
preview-account ones, which the export excludes. Re-running against the same
directory refused to overwrite (exit 1) as designed.

## Docs

`scripts/README.md` (script table), `docs/ANALYTICS.md` §2 (export table row +
"evidence, not a grade" subsection: cross-product/section-move/warm-up/
effective-rule/pseudonymity + protected-folder guidance), `docs/OPERATIONS.md`
§6 (the section-move rewrite caveat doesn't apply to this export) and §13
(final-exports step includes the command with `--out <protected folder>`).
