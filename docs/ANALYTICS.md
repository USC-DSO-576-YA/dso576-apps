# Analytics — participation & offline analysis

## 1. The two participation numbers (the locked decision)

Two plain sortable columns, **no composite score**. Both are whole-term /
current-state; both appear in the admin Roster tab and in the offline
`pull_responses.py --participation` CSV, computed from the same definitions.

### In-class participation (a rate)

```
in_class_rate = (# of the student's icw_submissions whose SESSION belongs to
                 the student's CURRENT section)
                ÷ (# of icw_sessions ever held for that section, whole term)
```

- "Held" = every session ever opened for the section — a currently-live
  session counts (it was held). No time-windowing.
- One submission per session per student (DB unique key), so the numerator is
  effectively "sessions participated in".
- A student moved between sections is measured against their **current**
  section only (submissions made in the old section don't count — accepted).
- **Zero-sessions guard**: a section that has held no sessions (term start,
  debug) has NO rate — `null`, never `NaN`/`∞`/0%. The UI shows "—", the CSV
  leaves the cell blank.

Code: `web/src/lib/class/participation.ts` (`inClassRate`,
`countHeldBySection`, `groupSubmissionsByStudent` — pure, unit-tested).

### Quiz participation (a count vs a target)

```
quiz_committed = # committed attempt_items on the student's section's
                 CURRENT quiz (sections.current_module_id)
```

shown against that module's `required_count` (e.g. "7 / 10"). Committed
means the student pressed Commit — drafts don't count. There is no division
here; a section with no current quiz set shows "—".

Code: `web/src/lib/quiz/participation.ts` (`currentModuleBySection`,
`committedByStudentModule`, pure `groupCommittedByModule`).

### Where they surface

- **Roster tab** (`/admin` → Roster): the two sortable columns; the "Low
  participation" chip fires at <50% in-class or 0 committed quiz items.
- **Roster CSV export** (`GET /api/admin/roster/export`): same columns, plus
  access codes.
- **Offline**: `uv run pull_responses.py --participation` →
  `scripts/out/participation.csv` — per student: section, instructor,
  `inclass_submitted`, `inclass_sessions_held`, `inclass_rate` (blank when
  zero sessions), committed counts per module (`quiz-01`…`quiz-13`), and
  `quiz_committed_total`. Preview students excluded.

### Preview students are excluded everywhere

The two instructor **preview students** (`students.preview_owner IS NOT
NULL` — see OPERATIONS.md §11) count in NONE of these numbers: not in either
participation column, not in the live-class tally / non-submitter list /
session CSV, not in the check-ins feed or overview counts, and not in any
offline export below. The one place they appear is the live monitor's
submissions list, explicitly marked "(preview)". So an instructor can rehearse
a quiz or live question end-to-end without polluting the class's data.

The Roster tab covers the **current** quiz only; the class-wide view of a
**past** quiz is `pull_responses.py --participation` (per-module committed
columns).

## 2. Offline-analysis exports

All read-only, all excluding preview students (and non-real sections), all
writing to the gitignored `scripts/out/`:

| Command | Output | What it's for |
|---|---|---|
| `uv run pull_responses.py --module quiz-NN` (or `--all`) | `out/<slug>/<student>.md`, one Markdown grading copy per student — prompts, the student's committed per-part answers with marks, answer keys, model answers, **rubrics**, and the stored AI evaluation | instructor records; the input for LLM-assisted review |
| `uv run pull_responses.py --participation` | `out/participation.csv` | the participation table above |
| `uv run export_grades.py --module quiz-NN` (or `--all`) | `out/<slug>/responses.csv` (row per student × committed question) + `summary.csv` (row per student) | spreadsheets |
| `uv run export_students.py` | `out/students.csv` — roster + codes + repo status + progress vs the active quiz | code emails, quick roster audits |

These files contain instructor-only material (rubrics, keys, codes) — they
are gitignored; keep them out of commits and out of anything students see.

## 3. Example: LLM-assisted analysis workflow

The exports are deliberately plain files so you can hand them to an LLM (e.g.
Claude Code running in this repo) for reading, with the DB untouched:

1. `cd scripts && uv run pull_responses.py --module quiz-05 && uv run
   pull_responses.py --participation`
2. Ask, for example:
   - *"Read `scripts/out/quiz-05/*.md`. Which questions did students most
     often get wrong or only partially right, and what misconception does
     each cluster share? Quote 2–3 anonymized answers per cluster."*
   - *"Cross-reference `scripts/out/participation.csv`: list students in
     section `mon_wed` whose in-class rate is < 0.5 AND whose quiz-05
     committed count is below 5, so I can check in with them."*
   - *"Draft next week's mini-review: 3 short-answer prompts targeting the
     top two misconceptions you found."*
3. Anything that should change the course then goes through the normal paths
   (question revisions per [EXTENDING.md](EXTENDING.md) §1 — same source id;
   outreach via the Roster tab / dossier).

For ad-hoc SQL, connect with `DATABASE_URL` (read-only queries; the
`export_responses` view is the convenient flat join, one row per attempt
item, instructor columns included).
