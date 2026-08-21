# 2026-08-21 — One `--out` output root across every exporter (issue #4)

Finishes the **"Weekly export ergonomics"** section of dso576-apps issue #4,
which the session that shipped `--inclass-sessions` (7bb96f2) did not cover.
The issue offered two branches — a thin `export_week.py` wrapper, or
"consistent explicit output-root arguments to the existing commands". This is
the second branch (Peng's call): no new script, no manifest, no wrapper.

## The problem

`--out` meant three different things: `export_accounts.py --out` was the
output ROOT, the brand-new `pull_responses.py --out` was the LEAF directory
for `--inclass-sessions` only (and was rejected in every other mode), and
`export_grades.py` / `--participation` / `--module` had no `--out` at all —
they always wrote into the repo's `scripts/out/`, so a weekly pull landed in
the repository and had to be copied into the protected folder by hand.

## What changed

- `pull_responses.resolve_out_root(out)` + `DEFAULT_OUT` — ONE resolver, now
  imported by `export_grades.py` and `export_accounts.py` so the CLIs cannot
  drift apart again.
- `--out DIR` is the output ROOT in **every** mode and every exporter; the
  layout under it is the unchanged `scripts/out/` layout:
  `<root>/<slug>/`, `<root>/participation.csv`, `<root>/accounts.csv`,
  `<root>/inclass/{sessions,responses}.csv`.
- New `--out` on `export_grades.py`; `pull_responses.py --out` now applies to
  `--module` / `--all` / `--participation` / `--inclass-sessions`.
- **Behavior change vs 7bb96f2 (hours old, no habits to break):**
  `--inclass-sessions --out DIR` now writes `DIR/inclass/…`, not `DIR/…`.
  That is the price of one uniform contract; docs updated with it.
- `--force` (the overwrite guard) stays `--inclass-sessions`-only; the CLI
  error message narrowed accordingly.
- `export_accounts.py` / `export_core.py` `--dry-run` now print the RESOLVED
  destination instead of "compiled OK", so you can check where a run lands
  before it runs. (`provision_codes.py --out` is untouched — there it names
  the code FILE, deliberately.)

Key paths: `scripts/pull_responses.py`, `scripts/export_grades.py`,
`scripts/export_accounts.py`, `scripts/export_core.py`.

## Tests

7 new pure tests (no DB): resolver default/str/Path; `--out` redirects all
four `pull_responses` modes; defaults still resolve under `scripts/out/`;
`--force` still rejected outside `--inclass-sessions`; `export_grades` and
`export_accounts` roots + defaults. The existing inclass dry-run test was
updated to the `<root>/inclass/` semantics. `uv run pytest -q` → **263
passed** (was 256); `uv run ruff check .` clean. Web suite untouched (no
`web/` file changed).

## Prod smoke (read-only, into a scratch "protected" root)

`export_accounts` (326 rows), `--participation` (326 rows),
`--inclass-sessions` (3 sessions / 0 responses — preview-only, correctly
excluded), `export_grades --all` and `pull_responses --all` (ps-quiz-01…13)
ALL landed under the one run directory, and `scripts/out/` was never created
in the repo. Re-running `--inclass-sessions` into the same root still refused
to overwrite without `--force`. Output deleted after the check.

## Not done (deliberate)

No `export_week.py` and no manifest (schema version / git commit / row counts
/ SHA-256). That was the other branch of the issue's either/or; if the weekly
routine later wants a provenance record, it goes in a wrapper that CALLS these
commands — the per-command `--out` contract above is what makes such a wrapper
thin.
