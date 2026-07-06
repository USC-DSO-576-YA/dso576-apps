# 2026-07-06 — Consolidation phase 5: homework + calendar (+ admin shell, §6a)

Plan §10.5. Suite: **250 passed + 1 skipped** (25 files; +48 tests over phase
4's 202), tsc clean, build clean (`/hw`, `/homework` alias, `/calendar`,
`/admin`, `/api/hw`, `/api/calendar`, `/api/admin/hw` + `/copy` + `/provision`
all in the route table). Layer guard green: `lib/hw/` imports core +
foundations only.

**DB NOTE:** the `hw_weeks` + `calendar_sessions` migration piece
(`db/migrations/202610_consolidation.sql`, phase-5 section) was WRITTEN
earlier and is still **NOT applied to live** (permission-gated). Everything
here is tested against mocks; `/hw`, `/calendar` and the admin Homework tab
will 500 on live until the migration piece is applied at phase-5 rollout.
`provision_week.py` degrades cleanly pre-migration (default prefix + note).

## lib/hw (plan §4 interfaces, verbatim)

- `hw/homework.ts` — `HomeworkWeek` exactly as specced. `ensureDefaultWeeks`
  (idempotent init: rows for quizzes 1–13, week 1 prefix `01-onboarding`, else
  zero-padded `02`..`13`, default instructions, due_items `["Practice Quiz N"]`;
  insert-only via `ignoreDuplicates` so admin edits are never clobbered; runs
  on first admin view AND first student read). `getHomeworkForStudent`
  (active week = `active_module_id` → `modules.quiz_number`; repo_name =
  `${prefix}-${uscId(email)}`, placeholder for NULL-email debug students;
  repo_url joined from cw_repos where kind = prefix, null until status
  `invited`). `upsertHomeworkWeek` / `copyHomeworkWeek` (scope enforced FIRST
  on source and every target via `canActOnSection` → HttpError 403).
  `provisionSectionWeek` → `BatchResult`: per-student sweep through
  `core/github.provisionRepo` (same writer as /setup week-1 and the offline
  script), statuses invited/skipped/error (+ pending in the type for the
  legacy enum); template = the week's `template_repo`, falling back to
  `GITHUB_TEMPLATE_REPO` only for the onboarding prefix — a non-onboarding
  week with no template refuses with `no_template` (manual/CLI week guard).
  Debug/shared section (no instructor → no org): every student reports
  `skipped` with a batch note, GitHub untouched (§5d).
- `hw/calendar.ts` — `CalendarRow` + `getCalendarForSection` ordered by
  `sort_order` (the PK part; session_label has "—"/"Final" rows).
- `hw/currentWeek.ts` — the current-week matcher in a db-free file so the
  client page can import it: parse `date_text` M/D, year inference month ≥ 8
  → 2026 else 2027 (`TERM_FALL_YEAR`), Mon–Sun weeks; range strings
  ("Dec 9–16") never highlight.

## Pages + API

- `/hw` (+ `/homework` redirect alias): calendar link at top; checklist —
  repo to clone (GitHub link, new tab) or expected-name-unlinked + "repo not
  yet created" note (§5d), week `instructions_md` (markdown), how-to-push
  commands, due items (Practice Quiz items link to /quiz). No active week →
  "No homework posted yet" + calendar link.
- `/calendar`: Unit · Session · Date · Quiz & What's Due; unit runs rendered
  as rowSpan "merged cells"; current week highlighted (gold) with a "this
  week" marker; no-class rows dimmed. Phone: unit label becomes a narrow
  vertical strip, cells wrap — NO horizontal page scroll. Empty → "No
  calendar for this section." (debug, §5d).
- `/admin` MINIMAL SHELL: login card (existing POST /api/auth/admin/login) +
  the six-tab bar (Live Class · Questions · Quizzes · Homework · Roster ·
  Overview) with only Homework live, rest "Coming in phase 7" stubs
  (phase 7 also flips the default tab to Live Class). Homework tab:
  scope-filtered section picker, 13-week expandable grid (repo_prefix,
  template_repo, instructions_md, due_items), auto-ensureDefaultWeeks on
  first view, Copy to my other sections (targets = same instructor's other
  sections), Provision week NN with per-student status report incl. skipped.
- APIs: `GET /api/hw`, `GET /api/calendar` (requireStudent first);
  `GET/PATCH /api/admin/hw`, `POST /api/admin/hw/copy`,
  `POST /api/admin/hw/provision` (requireAdmin first line; scope enforced
  before any read/write — 403 out-of-scope).
- Styles: `styles/hw.css` (hw + calendar) + `styles/admin.css`, wired into
  layout.tsx. Landing /hw + /calendar cards lost their "Coming soon" badges.

## Python (scripts/, established CLI style)

- `export_core.py` — now also dumps `calendar_sessions` → `out/calendar.csv`
  (`section_id,sort_order,session_label,date_text,unit,note`).
- `import_core.py` — consumes `calendar.csv` → `calendar_sessions` as a
  **per-section replace** (delete + re-insert per section present in the CSV;
  re-runnable; sections absent from the CSV keep their rows; missing file =
  skip with a note for older exports). New `validate_calendar` (columns, int
  sort_order, (section, sort_order) uniqueness, section FK against
  sections.json) runs in --dry-run too. Verified: dry-run parses the real
  `data/calendar.csv` (155 rows, 5 sections) clean.
- NEW `provision_week.py --section X --week NN --template ORG/REPO
  [--dry-run]` — §6a power path. Same cw_repos rows as the app (kind =
  hw_weeks.repo_prefix, falling back to the default prefix with a note when
  the row/table is missing), direct Postgres via db.py, GitHub REST via
  GITHUB_PROVISION_TOKEN (GITHUB_PAT fallback). Idempotent (invited rows
  skipped, error rows retried), per-student report, org invite best-effort,
  debug/shared sections refused. `--dry-run` needs neither GitHub nor a
  token — verified against live (read-only SELECTs only): section-of-6 plan
  printed, hw_weeks-missing fallback exercised, debug refusal exercised.
  NOT run for real (no GitHub calls, no DB writes this phase).

## Tests (+48, all mocked — no live DB/GitHub)

- `lib/hw/homework.test.ts` (25): ensureDefaultWeeks defaults
  ("01-onboarding", zero-padding, due items) + idempotency + partial-fill;
  getHomeworkForStudent §5d edges (no module / no section / unknown module /
  debug placeholder) + repo_url join (invited links, error doesn't) +
  auto-init on first read; upsert scope-first + patch normalization; copy
  fields + scope on source AND targets; provisionSectionWeek scope-first,
  no_template guard, invited/skipped/error statuses with the week's template
  (not the onboarding default), debug-section clean skip, week-1 env
  fallback; listWeeks ordering.
- `lib/hw/calendar.test.ts` (3): section filter + sort_order ordering +
  null-column defaults + empty state.
- `lib/hw/currentWeek.test.ts` (10): year inference, parsing, Monday-start
  weeks, boundaries, spring dates, unparseable rows.
- `app/api/admin/hw/route.test.ts` (10): requireAdmin first line on all four
  verbs (401 before any lib call), scope-filtered picker, out-of-scope 403,
  scope forwarding, lib 403 surfacing, bad-body 400, provision report
  passthrough.

## Verification

- `cd web && npx vitest run` → 250 passed, 1 skipped (25 files).
- `npx tsc --noEmit` → clean. `npm run build` → clean, all new routes listed.
- `cd scripts && uv run pytest test_answered.py` → 1 passed;
  `provision_week.py --help` + both dry-runs OK; `export_core.py --help/--dry-run`,
  `import_core.py --help/--dry-run` OK.

Not committed (per instructions). Next: phase 6 (/me + dossier — profiles +
checkins migration piece first).
