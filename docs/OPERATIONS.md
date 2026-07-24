# Operations — the professor's runbook

Everything here is doable from the admin console (`/admin`, default tab =
Live Class) unless it says "script". Scripts run from `scripts/`:
`cd scripts && uv sync` once, then `uv run <script.py> [flags]`; they read
`DATABASE_URL` (and friends) from `scripts/.env` or the repo-root `.env`.
Every script has `--help`, and the destructive-ish ones have `--dry-run`.

## 1. Open a live question in class

1. `/admin` → **Live Class** (the default tab) → pick your section.
2. Pick a bank question (or type an ad-hoc one) → check the student-view
   preview → **Open N minutes**.
3. Monitor live: countdown, "N of M responded", MCQ tally, per-field
   responses (auto-refresh), the non-submitter list. **+1/+2/+5 min** to
   extend, **Close now** to end early.
4. **Projected screen (optional):** click **Projector ↗** next to the admin
   tabs (or open `/admin/projector` in the browser window on the projected
   display — F11 for full screen). Big-type, anonymous view of the live
   question: prompt, countdown, "N responded" — never a student name or any
   open-ended answer text. Two toggles, both OFF until you click them:
   **Show results** (per-choice tally bars for MCQs; "N answered" for text
   fields) and **Reveal answer** (highlights the correct MCQ choice). Safe
   to leave on-screen while students answer; it refreshes itself every few
   seconds and needs your instructor sign-in (it's an admin page).
5. Afterwards: in the Sessions table, **Responses** expands any past session
   in-place — each text field's answers, newest first, capped at the 30
   newest per field. This is how you read the end-of-session reflection
   ("most interesting / most confusing") before planning the next class;
   preview answers are marked and never counted. Per-session **CSV** export
   (includes section + instructor columns) has the full set.

The legacy in-app quiz ZIP export is gone — bulk quiz-response pulls are
`scripts/pull_responses.py` (see `docs/ANALYTICS.md`).

While a question is open, students on `/hw` also see a slim "A live question
is open in class → Go to Class" banner (just the flag — nothing about the
question leaves `/class`).

One live question per section at a time (opening a new one closes the old).
Question content is snapshot at open time — editing the bank later never
disturbs a past session. Edit the bank in the **Questions** tab (list, editor
with live preview, JSON import/export, "Import starter bank"). Besides text
and multiple-choice, a question may include **Code (Python)** fields — paper
coding: students type a draft in the same paste-blocked Python editor the quiz
uses (nothing runs), and their typed code shows as a code block in the monitor,
digest, dossier and their `/me` history.

## 2. Advance / verify quizzes (weekly sanity check)

Normally automatic, two layers: the advance **self-heals when a student opens
the quiz** — a behind-schedule section is advanced on the spot — and the
`advance-sections` cron (class-aligned daily fires — `web/vercel.json`) is the
backstop for sections nobody opens (Hobby cron timing is ±59 min, so it can
miss a class start on its own). Both move each real section to the quiz its
schedule says, at `quiz_date @ section meeting time` (Pacific). Forward-only,
idempotent; every change lands in `quiz_change_log`; heartbeat in
`cron_health` (an "error" status there means the cron itself is failing —
check the Vercel logs). The **Overview** tab's *Ops health* card surfaces all
of this at a glance: the cron heartbeat (red when errored or stale >36 h —
remember quizzes also self-heal on quiz load), the last five quiz changes
(when / section / quiz / trigger), and a warning for any section whose
schedule can't resolve (it would otherwise never auto-advance).

To verify: `/admin` → **Quizzes** → each section shows *Current* vs *Schedule
says* with a ⚠ on divergence. A "⚠ no meeting time — never auto-advances" row
means that section's schedule can't be resolved (missing/invalid
`meeting_time`, or an unseeded track) — neither the self-heal nor the cron
will ever move it; fix the section's meeting time (or re-seed
`data/quiz_schedule.csv`) or advance it manually. **Set to scheduled** fixes a
lagging section; the manual override picker sets any quiz explicitly. The homework week follows
the quiz automatically (same `current_module_id`) — advancing the quiz IS
advancing the homework week.

Schedule changes: edit `data/quiz_schedule.csv` → `uv run seed_core.py`
(idempotent; never touches `enrollment_open` or current quizzes).

## 3. Homework week: edit + provision repos

**Edit the week** — `/admin` → **Homework** → section → expand the week
(1–13; rows exist with sensible defaults): repo prefix, template repo
(`ORG/REPO`; blank = manual/CLI week), instructions (markdown), due items.
**Copy to my other sections** clones one week's config across your sections.

**Provision the week's repos — button path (the normal path):**

1. In the week's row, set **Template repo** to this week's `ORG/REPO`
   template (create the template on GitHub first, mark it "Template
   repository").
2. Click **Provision week NN**. Per student it creates
   `<prefix>-<usc-id>` from the template in your instructor org and invites
   the student as a push collaborator. Big sections are provisioned in
   chunks of 15 — the button shows a "N/M students processed…" progress line
   and keeps going by itself until the whole section is done; leave the tab
   open.
3. Read the per-student report: `invited` (done) · `skipped` (already had the
   repo — idempotent) · `error` (fix the cause — usually a missing/invalid
   GitHub username on the Roster tab — and **re-click**: errors are retried,
   successes skipped).

Notes: week 1 is provisioned per-student automatically at `/setup` signup
(default template = `GITHUB_TEMPLATE_REPO`). A non-week-1 week with no
template refuses to provision (`no_template`) rather than stamping the wrong
repo. The debug section is always skipped cleanly.

**Repo prefixes are module slugs.** Each week's `repo_prefix` (= `cw_repos.kind`)
is the course-contents module folder slug: `01-onboard`, `02-trace`, `03-frame`,
`04-unpack`, `05-encode`, `06-analyze`, `07-connect`, `08-architect`,
`09-audit`, `10-test`, `11-prove`, `12-refactor`, `13-iterate` (source:
`MODULE_SLUGS` in `web/src/lib/core/github.ts`, mirrored in
`scripts/provision_week.py`). A student's repo is `<slug>-<usc-id>`, generated
from the GitHub template `<slug>-template`, so **create each week's
`NN-slug-template` repo** (public, "Template repository" on) before provisioning
that week. Renaming a slug ⇒ update `MODULE_SLUGS` + `provision_week.py`, run a
backfill migration for existing `hw_weeks.repo_prefix` / `cw_repos.kind` rows
(see `db/migrations/202607_module_slugs.sql`), and rename the GitHub template +
any already-provisioned student repos to match.

**Script path (for bespoke/randomized-per-student weeks):**

```bash
uv run provision_week.py --section mon_wed --week 3 \
  --template USC-DSO-576-PS/03-template [--dry-run]
```

Same idempotency, same `cw_repos` rows — `/hw` and `/me` link the repos
identically regardless of which path created them. Real runs need
`GITHUB_PROVISION_TOKEN`; `--dry-run` needs neither GitHub nor a token.
There is deliberately **no provisioning cron**.

### GitHub provisioning troubleshooting

- **Error rows** (the ⚠ next to a student's GitHub name on the Roster tab —
  hover it for the exact message; the provision report shows a clean code):
  the message says what to fix, then **re-provision** (re-click the week's
  button, or have the student redo the `/setup` step for week 1). Common ones:
  - *"could not resolve GitHub org for section …"* — the section has no
    instructor, or the instructor row has no `github_org`. Provisioning
    **never guesses an org**: fix the section/instructor config, then
    re-provision. Nothing was created on GitHub.
  - *"github username changed from X — re-provision"* — see the next bullet.
  - Anything mentioning an HTTP status is a GitHub-side failure (transient
    ones are already retried automatically) — re-provision.
- **Student gave the wrong GitHub username**: Roster tab → Edit → fix the
  username (paste-a-URL / `@name` inputs are cleaned up automatically). Saving
  an actual change flips their provisioned repos to error rows
  ("… changed — re-provision") and best-effort revokes the old account's
  invitations/access; then **re-provision** so the new account gets invited.
- **Pre-term smoke check**: before students arrive, validate each
  instructor's org + token once per section by provisioning week 1 for ONE
  student in each section (add a throwaway test student on the Roster tab if
  the roster is still empty — the preview student can't be used here: preview
  students are never provisioned, by design).
- **Section move side effects** (super-admin, confirmed inline in the edit
  row): participation is recomputed against the new section's sessions, the
  student's current quiz follows the new section's schedule, and any
  provisioned repo **stays in the old org** — re-provision after a move
  between instructors.

## 4. Roster import / export

- **Import** (per-section, re-runnable): Roster tab → CSV import card —
  matches by normalized email, adds new students (+ mints codes), flags
  absentees `on_roster=false` (never deletes), only fills GitHub usernames
  that are blank.
- **Bulk/offline import — the lock-down procedure** (the authoritative USC
  export, typically once at phase 1 → 2):
  1. `uv run import_roster.py --roster path/to/usc_export.csv --dry-run` —
     parses the CSV and maps sections, no DB.
  2. Run it without `--dry-run`: it prints the **change plan** — every
     insert, every update with the exact fields changing (name / section /
     on_roster), every student about to be flagged absent, and how many
     access codes will be minted — then asks `Apply these changes? [y/N]`.
     **Read the plan** (a wrong section column shows up here as mass section
     moves — answer N and nothing has happened). `--yes` skips the prompt
     for scripted runs.
  3. On confirm it first writes an **undo backup** of the affected students'
     current rows to `backups/roster-<timestamp>.json` (repo root,
     gitignored — contains student data, never commit) and prints the
     restore command, then applies everything in one transaction.
  4. **Undo**: `uv run import_roster.py --restore ../backups/roster-<ts>.json`
     re-applies the backed-up name/section/on_roster values (same confirm
     prompt; students the import *inserted* stay). To also remove the
     inserted students, add `--delete-inserts`: it deletes them (and their
     access codes) **only** if they have no committed quiz items and no
     in-class submissions — anyone with real work is skipped and listed with
     the reason.
  5. Finish the lock-down: lock each section in the admin **Enrollment
     panel** (§5) and email the codes (§6).
- **Export**: Roster tab → **Export CSV** — includes access codes and the two
  participation columns (this is the phase-2 "email the codes" artifact).
  Offline equivalent with quiz-progress columns:
  `uv run export_students.py` → `scripts/out/students.csv`.
- **Everyday upkeep**: add a student (+code), inline-edit GitHub username
  (**the only legal GitHub-change path** — an actual change marks their repos
  "re-provision", §3 troubleshooting), move sections (super-admin only; the
  edit row asks for an inline confirmation and lists the side effects),
  chips for Missing repo / Missing GitHub / Off-roster / No code / Low
  participation / Struggling, plus an **At risk** filter for week-1 triage:
  it shows students matching ANY concerning signal (the union of those
  chips, minus off-roster), sorted most-signals-first — the row's own chips
  and columns show why each student matched. No composite score by design.

## 5. Lock enrollment (phase 1 → 2)

Roster tab → Enrollment panel → toggle the section to **Locked** (confirm).
From that moment: no self-signup for the section, and email+GitHub sign-in
answers "Rosters are final — check your email for your access code". Students
sign in by code only. Toggle back anytime.

## 6. Email codes / reveal / re-mint

- **Email codes at lock time**: `uv run export_students.py`, mail-merge from
  `scripts/out/students.csv` (or use the Roster CSV export).
- **One student lost their code**: Roster tab → **Reveal** (masked by
  default) → Copy.
- **Code compromised**: Roster tab → **Re-mint** (confirm) — the old code
  AND any session cookie built on it die instantly; hand over the new code.

**Emailing the codes**: export the per-student CSV either from the Roster tab
(**Export CSV** — no terminal needed) or with `uv run export_students.py`
(→ `scripts/out/students.csv`), then mail-merge it from USC Outlook (one
email per student with their code). The CSV carries every access code —
**delete it as soon as the merge is sent**. Fallback for stragglers: Roster
tab → **Reveal** per student and send the code individually.

## 7. Check-ins & the dossier (before office hours)

- **Overview** tab: check-ins feed (who/status/message/when, struggling
  highlighted) + per-section stats.
- **Roster** tab: Check-in column (latest status dot + age; click the header
  to sort struggling to the top).
- Click any student name → `/admin/student/[id]` — the dossier: profile,
  check-in history, latest quiz answers + AI feedback, in-class responses
  (including end-of-session reflections), repos, participation numbers.
- Each AI-graded (text/code) answer there has a **Re-evaluate** button: force
  a fresh AI grade (works even on a successful one — e.g. after a bad/weird
  feedback report). It bypasses the answer cache, so the model really re-runs. Failed
  evals also self-heal on their own: the app auto-retries up to 3 times while
  the student views the question.

## 8. Calendar edits

The calendar is CSV-owned, per section:

1. Edit `data/calendar.csv` (columns:
   `section_id,sort_order,session_label,date_text,unit,note`).
2. `uv run import_core.py --dry-run` (validates), then
   `uv run import_core.py`. Calendar sync is a **per-section replace**: only
   sections present in the CSV are touched.
3. To pull the live state back into a file: `uv run export_core.py`
   → `scripts/out/calendar.csv`.

Sections may diverge (that's the design) — edit just that section's rows.

Safe to run against locked enrollment: `import_core.py` writes
`sections.enrollment_open` only for section rows that explicitly carry the
key (an `export_core.py` dump does; the checked-in `data/sections.json` does
not), so a calendar sync never silently re-opens a locked section.

## 9. Deploy

From `web/` (the Vercel project `dso576` — no hyphen — is linked there):

```bash
cd web
npm test && npm run build     # must be green
vercel                        # preview URL — click through it
vercel --prod                 # ship
```

- **Env vars** (Vercel project settings; template in `web/.env.example`):
  `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`,
  `ADMIN_PASSWORD`, `ADMIN_PASSWORD_PS`, `ADMIN_PASSWORD_YA`,
  `OPENROUTER_API_KEY`, `CRON_SECRET`, `GITHUB_PROVISION_TOKEN`,
  `GITHUB_TEMPLATE_REPO`, `GITHUB_REPO_OWNER`. (The old
  `INTERNAL_API_SECRET` / `QUIZ_APP_URL` / `GITHUB_REPO_PREFIX` / `GITHUB_PAT`
  are dead — do not re-add.)
- **Crons**: `web/vercel.json` declares the ONLY cron — `advance-sections`,
  8 class-aligned daily fires. Hobby-tier cron precision is ±59 min, so the
  cron is only the BACKSTOP — the advance self-heals when a student opens the
  quiz (§2). Check the per-project cron quota at deploy on the current Vercel
  plan; if the quota is tighter, collapse to 2–3 daily slots — the route is
  idempotent and date-driven, so fewer fires still converge the same day.
- **Schema state**: nothing is pending — every piece of
  `db/migrations/202610_consolidation.sql` is applied to live (each piece
  header carries an `-- APPLIED to live YYYY-MM-DD` marker; check those
  markers if you're ever unsure what's live). If a FUTURE migration/piece is
  added, apply it via `DATABASE_URL`, run `uv run check_rls.py`, and stamp
  its header with the applied marker before deploying code that needs it.

## 10. Weekly rhythm (term-time checklist)

1. Mon: glance at **Quizzes** (no ⚠), **Overview** feed for struggling
   students.
2. Before class: prepare/open the live question (§1); run the end-of-session
   reflection question if you use it.
3. After the quiz advances: set the new week's template + **Provision week
   NN** (§3).
4. As needed: roster upkeep (§4), calendar tweaks (§8), preview a revised
   quiz before it goes live (§11).

## 11. Preview mode — see the app as a student

You have a persistent **preview student** ("Peng (preview)" / "Yeganeh
(preview)" — one per instructor; the super-admin login can drive either).
It's a real student row, so quizzes, homework, live questions, `/me`,
check-ins, and real AI feedback all work — but **nothing it does counts
anywhere** (no roster/participation/tally/export appearance; the live monitor
shows its submissions marked "(preview)").

**Start a preview**: `/admin` → the **Preview as student** bar (above the
tabs, on every tab):

1. Pick a **section** — any section, including your co-instructor's, to see
   exactly what those students see. "No section" is allowed.
2. Pick a **quiz override** — a specific quiz, or "Follow section" to see the
   section's current quiz (the override sets `pinned_module_id`, which wins).
3. Click **Start preview** — a new tab opens signed in as the preview student
   (your admin session in this tab is untouched). Every student page shows a
   loud **PREVIEW** banner naming the section + quiz.

**Reset a quiz attempt**: quiz attempts persist (same rule as real students),
so after revising a quiz click **Reset quiz N attempt** to delete the preview
student's attempt for that quiz and see it fresh on the next preview.

**Exit**: the banner's **Exit preview** signs the preview student out and
returns to `/admin` (Back to admin keeps the preview session alive). Starting
a preview replaces any student session cookie in your browser — sign back in
with your own code if you were signed in as a real student for some reason.

## 12. Backups

The database is the single point of loss (code is in git; Vercel redeploys
from it). The Supabase **free tier has no automated backups** (paid plans add
daily backups / PITR — Database → Backups in the dashboard). The automated
backup story is **`.github/workflows/db-backup.yml`**: a daily `pg_dump`
uploaded as a GitHub Actions artifact (30-day rolling window, private repo).
It needs the `DATABASE_URL` repo secret (Settings → Secrets → Actions) —
until that is set, the run fails loudly on purpose. Restore: download the
artifact → `gunzip` → `psql` into a fresh DB. Manual dump any time, e.g.
alongside the weekly grading pull:

```bash
pg_dump "$DATABASE_URL" > backups/dso576-$(date +%F).sql
```

Keep a few weeks of dumps somewhere private (they contain student data and
access codes — never in git; the repo-root `backups/` dir is gitignored, and
the roster-import undo backups (§4) land there too). Restore = create/clean a
database, then `psql "$DATABASE_URL" -f backups/dso576-YYYY-MM-DD.sql`.

## 13. Secrets

Where every secret lives, whether it expires, and what breaks when you rotate
it. "Vercel" = the `dso576` project's env vars (template: `web/.env.example`);
"local `.env`" = the gitignored repo-root `.env` the scripts read (template:
`.env.example`).

| Var | Where set | Expiry | Rotation blast radius |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel + local `.env` | none | Not a secret (project URL); changes only if the Supabase project changes. |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel | none (until rotated in Supabase) | ALL server-side data access — rotate in Supabase, update Vercel, redeploy; the app is down against the DB in between. |
| `SESSION_SECRET` | Vercel | none | **Signs out everyone at once** — every student and admin cookie is invalidated the moment the new value deploys. Rotate outside class hours. |
| `ADMIN_PASSWORD` / `ADMIN_PASSWORD_PS` / `ADMIN_PASSWORD_YA` | Vercel | none | Only that admin login; existing admin cookies stay valid until expiry. |
| `OPENROUTER_API_KEY` | Vercel + local `.env` | none | Open-part (text/code) AI grading fails until updated (quiz taking and auto-graded parts keep working). Also add it as a **GitHub Actions repo secret**: the weekly `llm-slug-check` workflow validates the configured model slugs against OpenRouter and fails loudly if the secret is missing. |
| `CRON_SECRET` | Vercel | none | Must match what Vercel Cron sends — a mismatch silently stops `advance-sections` (watch `cron_health`). |
| `GITHUB_PROVISION_TOKEN` | Vercel + local `.env` | **YES — fine-grained PAT with an expiry date. Calendar the expiry** (GitHub also emails a warning). | Repo provisioning: `/setup` signup, the Homework tab's Provision button, and `provision_week.py` all error until a fresh token (admin on both instructor orgs) is set. |
| `GITHUB_TEMPLATE_REPO` / `GITHUB_REPO_OWNER` | Vercel (+ local `.env` for the owner fallback) | none | Config, not secrets — wrong values mis-target provisioning but leak nothing. |
| `DATABASE_URL` | local `.env` only (never Vercel) | none (rotates with the DB password) | Offline scripts only; the deployed app is unaffected. |

## 14. Plan tiers — the upgrade schedule (set 2026-07-08)

Capacity analysis: `development/log/2026-07-08-capacity-analysis.md`. Free
tiers hold to roughly **~150 students**; the term runs **up to 350 across 5
sections**. An adaptive-poll saving was built and then **deliberately
reverted** — responsiveness beats invocation savings (flat 4s /class poll is
the product decision). The plan is to PAY for headroom:

### Vercel → Pro ($20/mo): **upgrade NOW — before the first week of class**

- Why now: Hobby's 1M invocations/mo is exceeded ~4× at 350 students, and
  Hobby overage = the feature is **hard-paused for ~30 days** (the app goes
  dark mid-term; there is no pay-as-you-go on Hobby). Break-even is only
  ~90–100 students. Also settles Hobby's non-commercial-use ambiguity.
- **Repo-side changes needed: NONE.** Same team/project/domain/env vars —
  upgrade the `peng-shi-s-projects` team in the dashboard and you're done.
- Optional nice-to-have after upgrading (NOT required): Pro crons are
  accurate (per-minute), so the 8 daily entries in `web/vercel.json` could
  collapse to one `*/15 16-23 * * *` line — the lazy self-heal makes this
  cosmetic either way.

### Supabase → Pro ($25/mo): **needed during the term, not necessarily now**

Timeline at 350 students, heavy usage (start ~30 MB):
- **DB size** (500 MB cap): ~+25–30 MB/wk → crosses the 400 MB warning line
  around **week 11–12 (~mid-November)**. Size alone would let you wait.
- **Egress** (5 GB/mo cap): projected ~3.5–4.5 GB/mo from the **first full
  month** — this, plus Nano-compute sluggishness during class peaks, is what
  can bite early, and it's why "wait until November" is not guaranteed safe.
- Supabase over-limit is a **soft** grace period (emails, then throttling) —
  not Vercel's cliff — so deferring under watch is a legitimate choice.

**Decision rule: upgrade Supabase by end of week 2 of the term (~2026-09-04)
unless the dashboards say otherwise sooner** — and immediately if any of:
class-time queries feel slow · egress pacing past ~60% mid-month · DB past
400 MB. Hard ceiling either way: **before November** (DB size).
- **Repo-side changes needed: NONE.** The project upgrades in place — same
  URL, same `DATABASE_URL`, same service-role key. One caveat: the included
  Nano→Micro compute change **restarts the DB (~2 min)** — do it outside
  class hours. Pro adds daily backups (our `db-backup.yml` workflow stays as
  belt-and-suspenders) and removes inactivity pausing.

### Dashboards (check weekly during weeks 1–3, then monthly)

- **Vercel**: https://vercel.com/peng-shi-s-projects/~/usage — Function
  Invocations (1M/mo on Hobby), Active CPU (4 hr), Provisioned Memory
  (360 GB-hr), Fast Data Transfer (100 GB). Vercel emails at 75%/100%.
- **Supabase**: https://supabase.com/dashboard/org/_/usage and
  https://supabase.com/dashboard/project/rnznybazgbrzdhxhwwbp/reports —
  Database size, Egress, and Reports → Database (CPU/RAM during a class
  hour).
- Free-tier gotcha until upgraded: Supabase Free **pauses projects after ~1
  week of inactivity** (winter break — restore from the dashboard).

## 15. Next term / new instructor

Next term checklist (all four move together — a unit test fails if term.ts
moves and the code fallback doesn't):

1. `web/src/lib/core/term.ts` — bump `TERM_FALL_YEAR` + `TERM_START_ISO`.
2. `data/quiz_schedule.csv` — new quiz dates, then `uv run seed_core.py`
   (`--dry-run` first).
3. `data/calendar.csv` — new session dates, then `uv run import_core.py`.
4. `web/src/lib/quiz/schedule.ts` `SCHEDULE` (the empty-DB fallback) — the same
   new dates.

Adding an instructor: append the id to `INSTRUCTOR_IDS` in
`web/src/lib/core/instructors.ts`, set `ADMIN_PASSWORD_<ID>` in Vercel, and add
the `instructors` DB row (`data/instructors.json` → `seed_core.py`) — full
walkthrough in [EXTENDING.md](EXTENDING.md) §2.

## 16. Quiz content: seed, hand off, export (parts model)

Quiz content is file-owned — ONE authoring file per module,
`data/quiz-NN.json` (markdown prompt + parts carrying their answer keys
inline). Editing walkthrough: [EXTENDING.md](EXTENDING.md) §1.

- **Seed** (script): `uv run seed_questions.py --dry-run --module quiz-NN`
  validates the file (JSON Schema + the spec's 14 semantic checks — no DB,
  `DATABASE_URL` not needed), then run without `--dry-run` to seed; `--all`
  does every data file with a `"questions"` key. Re-seeding is safe
  (idempotent upserts), and revisions self-invalidate: a changed question
  drops its stale LLM-feedback cache, and an answer-key change re-grades
  already-committed auto parts in the same transaction — no manual SQL.
- **Generating content — the handoff**:
  [QUIZ_BANK_SPEC.md](QUIZ_BANK_SPEC.md) is the self-contained authoring
  contract (the six part kinds, answer-accept rules, worked examples, the
  exact validation errors). For **expanding a finalized sample set into a
  full bank**, use the reviewed generation prompt in
  [QUIZ_BANK_GENERATION.md](QUIZ_BANK_GENERATION.md) — it defines the
  whole workflow (parameters, where the agent works, verification
  protocol, report, and the capability-request escalation when a question
  shape isn't supported yet); the content agent validates with `--dry-run`
  only, and Peng reviews the report, seeds, and previews (§11). This
  replaces the old MCQ/interview-bank pipeline; per-option explanations
  are now a REQUIRED authored field, so there is no enrich step anymore.
- **Exports** (script, see [ANALYTICS.md](ANALYTICS.md)):
  `uv run pull_responses.py --module quiz-NN` — one Markdown grading copy
  per student, every part rendered per its kind with the stored per-cell
  ✓/✗ marks, answer keys, model answers, rubrics, and AI feedback.
  `uv run export_grades.py --module quiz-NN` — `responses.csv` +
  `summary.csv`, scored as **`auto_parts_correct` / `auto_parts_total`**
  (plus open-parts-answered counts) — the replacement for the old `mcq_pct`;
  a hybrid question with a perfect table but a wrong justification is NOT
  presented as simply "Correct".
- **Cutover step (one-time, per module)**: today's `quiz-NN.json` files were
  machine-converted from the legacy banks onto the synthetic routes
  **`MCQ` / `R1` / `R2`**. When a module's REAL bank file lands, purge the
  placeholders first — while no real attempts exist, delete that module's
  questions with `route in ('MCQ','R1','R2')` (or re-truncate) — then seed
  the real file. **The DB purge and the removal of the legacy questions +
  their draws from `data/quiz-NN.json` must land as ONE reviewed commit,
  seeded immediately** — if the file still carries legacy content, the next
  `seed_questions.py --all` (or `--module`) resurrects every purged
  placeholder. Converted sources (`MCQ-*`/`R1-*`/`R2-*`) are disjoint from
  real ones (`NN-QNN`), so they never upsert away on their own; the seeder's
  stale-route warning is the tripwire if a purge is missed — note it fires
  only on live seeds, never under `--dry-run`. After the last
  module cuts over, delete the converter and its inputs
  (`scripts/convert_legacy_bank.py`, `scripts/parsers.py`, `data/banks/`,
  `data/mcqs-quiz-NN.json`, `scripts/enrich_mcq_explanations.py`,
  `data/_module-template.json`) and drop the
  `legacy_choice_explanations_snapshot` table.
