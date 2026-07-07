# Instructor preview mode — APPROVED design (2026-07-06), implement AFTER cutover

> **IMPLEMENTED 2026-07-07** — see `development/log/2026-07-07-preview-mode.md`.
> One deliberate deviation: the flag is `students.preview_owner text unique
> references instructors(id)` (NULL for everyone; 'ps'/'ya' on the two preview
> rows) instead of the bare `is_preview boolean` below; code derives
> `is_preview = preview_owner IS NOT NULL`. Rationale in the log (unambiguous
> scope→row lookup; one-per-instructor becomes a DB invariant).

Replaces the 13 hard-coded debug students + `debug` section with per-instructor
preview identities. Decisions locked with Peng 2026-07-06 (voice + follow-up):

## Design

- **Two persistent preview students**: one for `ps`, one for `ya`. NO third for
  the `all` scope. **No scope limits on preview students** — either instructor
  may set theirs into ANY section (including each other's) to see what those
  students see.
- Mechanism: a preview student is a REAL `students` row flagged
  **`is_preview boolean`** (new column). Its `section_id` and
  `pinned_module_id` are settable from an admin-console "Preview" control
  (pick section and/or quiz override → "Start preview" sets the student
  session cookie alongside `dso_admin`; loud banner on every student page:
  "PREVIEW — viewing <section> · <quiz> — Exit").
  `pinned_module_id` already wins over the section quiz in
  `core/identity.active_module_id` — no engine changes.
- **Preview students can do everything real students do** (drafts, commits,
  real LLM eval, live-class submissions, check-ins, /me, /hw) so all flows are
  debuggable end-to-end.
- **Nothing they do counts in tallies; everything shows "(preview)" in
  dashboards.** Exclusion list (grep-able, must be exhaustive): roster list,
  both participation columns, live-class tally + non-submitters + CSV export,
  check-ins feed, provisioning batches, `pull_responses.py`, overview counts.
  Monitor/dossier-style views SHOW the rows marked "(preview)".
- **"Reset this quiz" button** in the preview control: deletes the preview
  student's attempt row for the chosen module (cascade cleans items) so a
  revised quiz can be previewed fresh.
- Priority surfaces: quizzes, homework, /me + check-in. No need to preview
  phase-2/roster-locked behavior.

## Migration

1. `202610_consolidation.sql` gains a piece: `alter table students add column
   is_preview boolean not null default false;` + insert the two preview rows
   (names "Peng (preview)", "Yeganeh (preview)", NULL email → already
   non-provisionable) + mint codes.
2. Implement the admin Preview control + banner + exclusion filters + reset
   button + tests (exclusion tested per aggregation site).
3. **Delete the `debug` section + its 13 students** and retire
   `seed_debug_codes.py` (plan §5c KEEP verdict superseded by this).
4. Docs: DATA_MODEL (flag + exclusion rule), OPERATIONS (how to preview),
   ANALYTICS (exclusion note).
