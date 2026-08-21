# Analytics — participation & offline analysis

Everything here is **handle-keyed** — the app holds no names. To attach a name
to a handle (for grading or outreach) you join the export against the OneDrive
handle↔person mapping **offline**, on the USC laptop (see
[OPERATIONS.md](OPERATIONS.md)). The handle is the join key.

## 1. The two participation numbers (the locked decision)

Two plain sortable columns, **no composite score**. Both are whole-term /
current-state; both appear in the admin Accounts tab and in the offline
`pull_responses.py --participation` CSV, computed from the same definitions.

### In-class participation (a rate)

```
in_class_rate = (# of the account's icw_submissions whose SESSION belongs to
                 the account's CURRENT section, warm-up sessions excluded)
                ÷ (# of NON-WARM-UP icw_sessions ever held for that section,
                   whole term)
```

- "Held" = every session ever opened for the section — a currently-live
  session counts (it was held). No time-windowing.
- **Warm-up sessions (`icw_sessions.is_warmup = true`) are excluded from BOTH
  sides** — the held count AND the submission count. Session 1 runs as a
  warm-up so the codeless ~10% aren't penalized on day 1; a warm-up submission
  changes neither number (unit-tested).
- One submission per session per account (DB unique key), so the numerator is
  effectively "sessions participated in".
- An account moved between sections is measured against their **current**
  section only. Accepted rounding (plan §2.2.3): a section-moved account's
  denominator includes the new section's pre-move sessions — rare, and mostly
  inside the chip-suppressed first two weeks.
- **Late-enrollee fairness** (plan §2.4): the denominator counts only sessions
  held on/after `accounts.created_on`, so a week-3 add isn't measured against
  weeks it couldn't attend.
- **Zero-sessions guard**: a section that has held no (non-warm-up) sessions
  has NO rate — `null`, never `NaN`/`∞`/0%. The UI shows "—", the CSV leaves
  the cell blank.

Code: `web/src/lib/class/participation.ts` (`inClassRate`,
`countHeldBySection`, `groupSubmissionsByStudent` — pure, unit-tested).

### Quiz participation (a count vs a target)

```
quiz_committed = # committed attempt_items on the account's section's
                 CURRENT quiz (sections.current_module_id)
```

shown against that module's **sample-quiz participation target
R = min(S × expected_samples, pool size)** (e.g. "7 / 12"), where S is the
per-sample size (`sample_size_override`, else the seed's `required_count`) —
see [OPERATIONS.md](OPERATIONS.md) §2b for the model and where each factor is
set. (Before the sample-quizzes change this was measured against
`modules.required_count` directly.) Committed means the account pressed
Commit — drafts don't count. **Late-enrollee fairness**: the quiz column
counts only quizzes released on/after `accounts.created_on`. A section with
no current quiz set shows "—".

Code: `web/src/lib/quiz/participation.ts` (`currentModuleBySection`,
`committedByStudentModule`, pure `groupCommittedByModule`); the S/E/R math
lives in `web/src/lib/quiz/samples.ts` (the single source of truth every
consumer goes through).

### Where they surface

- **Accounts tab** (`/admin` → Accounts): the two sortable columns; the "Low
  participation" chip fires at <50% in-class or 0 committed quiz items —
  **suppressed for accounts younger than ~14 days** (`created_on`) so a recent
  add doesn't carry a false "behind" signal.
- **At-risk export** (`GET /api/admin/accounts/export`): handle-keyed CSV —
  section, chips/reasons (incl. **Never signed in**), latest check-in status +
  date, participation ×2, note-set flag. **No access codes** (codes never
  appear in list payloads); join to people outside this repo for outreach.
- **Offline**: `uv run pull_responses.py --participation` →
  `scripts/out/participation.csv` — per account: handle, section, instructor,
  `inclass_submitted`, `inclass_sessions_held` (warm-ups excluded), `inclass_rate`
  (blank when zero sessions), committed counts per module (`quiz-01`…`quiz-13`),
  and `quiz_committed_total`. Preview accounts excluded.

### Preview accounts are excluded everywhere

The two instructor **preview accounts** (`accounts.preview_owner IS NOT NULL`
— see [DATA_MODEL.md](DATA_MODEL.md)) count in NONE of these numbers, nor in
any offline export below. The one place they appear is the live monitor's
submissions list, explicitly marked "(preview)".

The Accounts tab covers the **current** quiz only; the class-wide view of a
**past** quiz is `pull_responses.py --participation` (per-module committed
columns).

### Date-only semantics

There are no clock timestamps on account-linked rows. `attempt_items.committed_on`
is a Pacific **date** (was `committed_at`); in-class submitted-vs-draft derives
from the `icw_submissions.submitted` boolean OR the session having closed (the
close time lives on `icw_sessions`, an instructor-action row that keeps clock
time). Ordering within the two rebuilt bigserial tables (`icw_submissions`,
`account_checkins`) is by `id`, not by time.

## 2. Offline-analysis exports

All read-only, all excluding preview accounts (and non-real sections), all
writing to the gitignored `scripts/out/`, all **handle-keyed** (no names):

| Command | Output | What it's for |
|---|---|---|
| `uv run pull_responses.py --module ps-quiz-NN` (or `--all`) | `out/<slug>/<handle>.md`, one Markdown grading copy per account — prompts, committed per-part answers with marks, answer keys, model answers, **rubrics**, and the stored AI evaluation | instructor records; the input for LLM-assisted review |
| `uv run pull_responses.py --participation` | `out/participation.csv` | the participation table above (warm-ups excluded both sides) |
| `uv run pull_responses.py --inclass-sessions` | `out/inclass/sessions.csv` (one row per session: session-time `section_id`, Pacific `session_date`, `is_warmup`, `closed`, the question snapshot — slug/title/prompt/fields JSON) + `out/inclass/responses.csv` (one row per EXISTING submission/draft: handle, stored `submitted`, derived `effective_submitted`, stored responses JSON) | **session-level in-class evidence** for the private participation-grading workflow (see below) |
| `uv run export_grades.py --module ps-quiz-NN` (or `--all`) | `out/<slug>/responses.csv` (row per account × committed question) + `summary.csv` (row per account, scored `auto_parts_correct`/`auto_parts_total`) | spreadsheets → grades into Brightspace after the mapping join |
| `uv run export_accounts.py` | `out/accounts.csv` — one row per account: handle, section, chips (Never signed in / Low participation / Struggling), latest check-in, participation ×2, note-set flag | the **weekly glean + at-risk twin** (the durable OneDrive record AND the outreach list; see OPERATIONS) |

Re-pulling recomputes `is_homework` under the **current** sample-quiz
settings (S × E → R, [OPERATIONS.md](OPERATIONS.md) §2b), so a historical
pull can differ from a fresh one after a settings change.

`--dry-run` on any of these prints the plan / compiles without touching the DB.
These files contain instructor-only material (rubrics, keys) and the handle↔work
mapping — they are gitignored; keep them on the USC laptop / OneDrive, out of
commits and out of anything students see.

**Grading joins happen OFFLINE.** The exports are handle-keyed; to produce a
Brightspace-ready gradebook you join `out/*.csv` against your own handle↔student
record (kept on USC systems, never in this repo) on
the handle column — the app and these files never carry the name.

### The in-class session export is EVIDENCE, not a grade

`--inclass-sessions` exists because the syllabus's session-level participation
rule (roll call + genuine effort, partial credit, excusals that transfer
weight) cannot be derived from the cumulative `participation.csv`. The export
deliberately supplies only the **stable session-level facts**:

- **No cross-product**: `responses.csv` holds only rows that exist in the DB —
  a missing submission stays an absent row; who was *expected* comes from the
  private roster / `Roll Call.xlsx`, outside this repo.
- **Session-time `section_id`** is preserved on the session row (and response
  rows carry no section at all), so a later account section move never
  rewrites the historical record — the known move-rewrite caveat of the
  cumulative rate ([OPERATIONS.md](OPERATIONS.md) §6) doesn't apply here.
- **Warm-ups are retained** with `is_warmup=true` so downstream code can audit
  the exclusion; the cumulative export continues excluding them from both
  numerator and denominator.
- `effective_submitted` uses the SAME rule as every participation number
  (`submitted` OR the session closed — `is_effective_submission` in
  `pull_responses.py`, mirroring `effectiveSubmitted` in
  `web/src/lib/class/live.ts`).
- **Pseudonymous like everything else**: handle-keyed, no name/email/code, no
  identity crosswalk, date-only. Roll call, excusals, partial-effort review,
  and the official participation grade are computed in the private protected
  workflow (USC laptop / OneDrive), **never in this repo**.

`--out DIR` writes straight into an instructor-selected protected folder (the
pair lands in `<DIR>/inclass/`); the command refuses to overwrite an existing
`sessions.csv`/`responses.csv` unless you pass `--force`. Treat the output like
every other export here: gitignored, kept on USC systems, never shared with
students.

### `--out`: one output root for every export

`--out DIR` means the same thing in **every** exporter — the output ROOT, i.e.
the stand-in for `scripts/out/`. The layout underneath is identical wherever
the root points, so a whole weekly pull can go straight to a protected folder
instead of landing in the repository and being copied by hand:

| command | file(s) under the root |
| --- | --- |
| `export_accounts.py --out DIR` | `accounts.csv` |
| `pull_responses.py --participation --out DIR` | `participation.csv` |
| `pull_responses.py --module <slug> --out DIR` | `<slug>/<handle>.md` |
| `pull_responses.py --inclass-sessions --out DIR` | `inclass/sessions.csv` + `responses.csv` |
| `export_grades.py --module <slug> --out DIR` | `<slug>/responses.csv` + `summary.csv` |

Omit `--out` and every command writes to the repo-local, gitignored
`scripts/out/` exactly as before. `--dry-run` prints the resolved destination
without connecting to the DB, so you can check where a run would land first.
The `--force` overwrite guard remains specific to `--inclass-sessions`.

## 3. Example: LLM-assisted analysis workflow

The exports are deliberately plain files so you can hand them to an LLM (e.g.
Claude Code running in this repo) for reading, with the DB untouched:

1. `cd scripts && uv run pull_responses.py --module ps-quiz-05 && uv run
   pull_responses.py --participation`
2. Ask, for example:
   - *"Read `scripts/out/quiz-05/*.md`. Which questions did students most
     often get wrong or only partially right, and what misconception does
     each cluster share? Quote 2–3 answers per cluster (by handle)."*
   - *"Cross-reference `scripts/out/participation.csv`: list handles in
     section `mon_wed` whose in-class rate is < 0.5 AND whose quiz-05
     committed count is below 5, so I can check in with them."*
   - *"Draft next week's mini-review: 3 short-answer prompts targeting the
     top two misconceptions you found."*
3. Anything that should change the course then goes through the normal paths
   (question revisions per [EXTENDING.md](EXTENDING.md) §1 — same source id;
   outreach via the Accounts tab / dossier, or an at-risk export + mapping
   join + USC email).

For ad-hoc SQL, connect with `DATABASE_URL` (read-only queries; the
`export_responses` view is the convenient flat join, one row per attempt
item, handle-keyed, instructor columns included).
