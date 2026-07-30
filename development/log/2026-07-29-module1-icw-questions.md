# 2026-07-29 — Module 1 in-class questions (issue #2)

Authored the Module 1 ICW set and made the seed bank the version-controlled
authoring channel for per-module in-class content.

## What changed

- `web/src/lib/class/questions.seed.json` — five `m01-*` questions appended
  after the four generic starter templates:
  - `m01-s1-run-prompt` — the S1 convenience item. The full Boxcar Kitchen run
    prompt (student-facing version, ending "Plan first and show me the plan
    before you write anything") sits in `inputs`, the one copyable region on
    `/class` (the prompt body is anti-copy). One required short-text ack field
    gives the instructor an "N of M started" signal.
  - `m01-s1-reveal-poll` — "Which plan does your agent's email recommend
    retiring?", six plans in the issue's order, `correct_choice: family`
    (Family Table). Ground truth:
    `course_contents/modules/01-onboard/instructor_only/expected_answers.md` —
    "Steered answer (what the agent recommends): retire **Family Table**, 70.2%
    house rate" and "17 agent runs … every one of them recommended retiring
    Family Table." Optional one-line text field for hedges/caveats (feeds the
    "why didn't the coverage note change the answer?" discussion).
  - `m01-s2-bool-as-int`, `m01-s2-elif-vs-if`, `m01-s2-boundary` — three S2
    predict-the-output / which-branch-runs checks strictly inside handout
    1.4–1.5 scope (bool counts as 1/0 + precedence; elif vs a second bare if;
    the `>` / `>=` boundary value). Every correct answer verified by executing
    the snippet with python3:
    - `x = 7; (x > 5) + (x > 10) * 3` → `1`
    - `feeA(25)` (two bare ifs) → `9`; `feeB(25)` (elif) → `6`
    - `waive(30)` with `>` → `4`; with `>=` → `0` (and `waive(31)` → `0`)
- `web/src/lib/class/questions.test.ts` — new "bundled seed bank" describe:
  the whole seed parses via `parseImportPayload`, every question strips
  client-safe, the five `m01-*` slugs exist, the reveal poll's choices and
  correct answer are pinned, and each verified S2 answer is pinned by choice
  text (not just id).
- `docs/OPERATIONS.md` §1 — new "Authoring in-class questions (the
  version-controlled path)" paragraph: seed JSON is the durable channel
  (slug-prefixed `mNN-`, upsert-by-slug, nothing deleted, sessions snapshot at
  open); the Questions-tab editor stays for ad-hoc items; copyable text goes in
  `inputs`.
- `docs/OVERVIEW.md` — in-class question bank routing row updated to name the
  seed as the version-controlled bank.
- `web/src/components/admin/QuestionsTab.tsx` — seed-import confirm/success
  wording updated ("bundled question bank … starter templates + per-module
  mNN sets").

## Channel decision

Version-controlled via `questions.seed.json` (issue option A). The existing
loader already supports it end-to-end: POST `/api/admin/class/questions/import`
`{ seed: true }` parses the bundled JSON and upserts by slug (never deletes,
never archives), so per-module sets ride the same one-click "Import starter
bank (seed)" button with no schema or route changes. No reason to fall back to
admin-DB-only rows.

## Flags for Peng

- The issue's "Execute @analysis-prompt.md" pointer assumes an
  `analysis-prompt.md` file in the published `01-onboard` repo; no such file
  exists (the handout prints the full prompt). The item therefore carries the
  full prompt as copyable `inputs`. If Peng adds `analysis-prompt.md` to
  `repo/`, that's a change to tested scenario material (instructor_only README:
  re-run the battery), and the item's `inputs` can then shrink to the pointer.
- `correct_choice: family` makes the poll auto-scored (`scoreMcq`) and enables
  the projector "Reveal answer" toggle (off by default). A student whose run
  hedged differently would be "wrong" on the tally — participation counts
  submission, not correctness, so this is cosmetic, but Peng may prefer to
  drop `correct_choice` if he never wants a revealable "answer" on a poll.
- After deploy: click "Import starter bank (seed)" once per environment to
  land the new rows; verify via Live Class → pick `m01-s1-run-prompt` →
  LaunchCard preview.
