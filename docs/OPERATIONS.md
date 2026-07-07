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
4. Afterwards: the Sessions table has per-session CSV export (includes
   section + instructor columns).

The legacy in-app quiz ZIP export is gone — bulk quiz-response pulls are
`scripts/pull_responses.py` (see `docs/ANALYTICS.md`).

One live question per section at a time (opening a new one closes the old).
Question content is snapshot at open time — editing the bank later never
disturbs a past session. Edit the bank in the **Questions** tab (list, editor
with live preview, JSON import/export, "Import starter bank").

## 2. Advance / verify quizzes (weekly sanity check)

Normally automatic: the `advance-sections` cron (7 daily fires,
`web/vercel.json`) advances each real section to the quiz its schedule says,
at `quiz_date @ section meeting time` (Pacific). Forward-only, idempotent;
every change lands in `quiz_change_log`; heartbeat in `cron_health`.

To verify: `/admin` → **Quizzes** → each section shows *Current* vs *Schedule
says* with a ⚠ on divergence. **Set to scheduled** fixes a lagging section;
the manual override picker sets any quiz explicitly. The homework week follows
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
   the student as a push collaborator.
3. Read the per-student report: `invited` (done) · `skipped` (already had the
   repo — idempotent) · `error` (fix the cause — usually a missing/invalid
   GitHub username on the Roster tab — and **re-click**: errors are retried,
   successes skipped).

Notes: week 1 is provisioned per-student automatically at `/setup` signup
(default template = `GITHUB_TEMPLATE_REPO`). A non-week-1 week with no
template refuses to provision (`no_template`) rather than stamping the wrong
repo. The debug section is always skipped cleanly.

**Script path (for bespoke/randomized-per-student weeks):**

```bash
uv run provision_week.py --section mon_wed --week 3 \
  --template USC-DSO-576-PS/03-template [--dry-run]
```

Same idempotency, same `cw_repos` rows — `/hw` and `/me` link the repos
identically regardless of which path created them. Real runs need
`GITHUB_PROVISION_TOKEN`; `--dry-run` needs neither GitHub nor a token.
There is deliberately **no provisioning cron**.

## 4. Roster import / export

- **Import** (per-section, re-runnable): Roster tab → CSV import card —
  matches by normalized email, adds new students (+ mints codes), flags
  absentees `on_roster=false` (never deletes), only fills GitHub usernames
  that are blank. Bulk/offline alternative:
  `uv run import_roster.py --roster path/to/usc_export.csv --dry-run` first,
  then without.
- **Export**: Roster tab → **Export CSV** — includes access codes and the two
  participation columns (this is the phase-2 "email the codes" artifact).
  Offline equivalent with quiz-progress columns:
  `uv run export_students.py` → `scripts/out/students.csv`.
- **Everyday upkeep**: add a student (+code), inline-edit GitHub username
  (**the only legal GitHub-change path**), move sections (super-admin only),
  chips for Missing repo / Missing GitHub / Off-roster / No code / Low
  participation / Struggling.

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

## 7. Check-ins & the dossier (before office hours)

- **Overview** tab: check-ins feed (who/status/message/when, struggling
  highlighted) + per-section stats.
- **Roster** tab: Check-in column (latest status dot + age; click the header
  to sort struggling to the top).
- Click any student name → `/admin/student/[id]` — the dossier: profile,
  check-in history, latest quiz answers + AI feedback, in-class responses
  (including end-of-session reflections), repos, participation numbers.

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

## 9. Deploy

From `web/` (the Vercel project `dso-576` is linked there):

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
  7× daily (16:00–22:00 UTC). Check the per-project cron quota at deploy on
  the current Vercel plan; if the quota is tighter, collapse to 2–3 daily
  slots — the route is idempotent and date-driven, so fewer fires still
  converge the same day.
- **Before the first deploy of a schema-touching change**: apply the pending
  migration (`db/migrations/202610_consolidation.sql`) via `DATABASE_URL`,
  then `uv run check_rls.py`.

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
