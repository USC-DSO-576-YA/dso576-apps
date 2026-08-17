# Operations — the professor's runbook

Everything here is doable from the admin console (`/admin`, default tab =
Live Class) unless it says "script". Scripts run from `scripts/`:
`cd scripts && uv sync` once, then `uv run <script.py> [flags]`; they read
`DATABASE_URL` (and friends) from `scripts/.env` or the repo-root `.env`.
Every script has `--help`; the account-desk and purge scripts are **dry-run by
default** and execute only with `--apply`.

**The app is pseudonymous.** An account is a public **handle** (`S-` + 6, e.g.
`S-K4M7X2`) + a secret **access code** (12 chars, `XXXX-XXXX-XXXX`). The DB
holds no names — the handle↔person mapping lives **only on USC OneDrive/laptop**.
Every account is pre-minted from the roster before term; there is no self-signup.
Decision record: `development/shared/FERPA_DEIDENT_PLAN.md`.

---

## 1. Open a live question in class

1. `/admin` → **Live Class** (the default tab) → pick your section.
2. Pick a bank question (or type an ad-hoc one) → check the student-view
   preview → **Open N minutes**.
   - **Session 1 (and any demo): turn ON the "warm-up (doesn't count)"
     toggle** in the open dialog — it sets `icw_sessions.is_warmup` and the
     session is excluded from participation on BOTH sides (held count AND
     submissions). Counting starts at session 2. (Forgetting this hands the
     codeless ~10% a day-1 participation miss that chip suppression doesn't
     cover — see the day-1 checklist, §5.)
3. Monitor live: countdown, "N of M responded", MCQ tally, per-field
   responses (auto-refresh), the non-submitter list — students show as
   **handles** (click-to-copy; use the lookup sheet or find-by-handle to put a
   name to one). **+1/+2/+5 min** to extend, **Close now** to end early.
4. **Projected screen (optional):** click **Projector ↗** next to the admin
   tabs (or open `/admin/projector` full-screen). Big-type, anonymous view:
   prompt, countdown, "N responded" — never a handle or any open-ended answer.
   Two toggles, both OFF until you click them: **Show results** (per-choice
   tally bars; "N answered" for text fields) and **Reveal answer**. Safe to
   leave on-screen while students answer.
5. Afterwards: in the Sessions table, **Responses** expands any past session
   in-place — each text field's answers, newest first, capped at the 30
   newest per field. This is how you read the end-of-session reflection before
   planning the next class; preview answers are marked and never counted.
   Per-session **CSV** export (section + instructor columns) has the full set.

One live question per section at a time (opening a new one closes the old).
Question content is snapshot at open time — editing the bank later never
disturbs a past session. Edit the bank in the **Questions** tab (list, editor
with live preview, JSON import/export, "Import starter bank"). A question may
include **Code (Python)** fields — students type a draft in the paste-blocked
editor (nothing runs), shown as a code block in the monitor and dossier.

**Authoring in-class questions (the version-controlled path).** Prepared
per-module ICW sets live in git, in the bundled seed bank
`web/src/lib/class/questions.seed.json`, alongside the generic starter
templates — slug-prefixed `mNN-` (e.g. `m01-s1-reveal-poll`), so module content
review covers them. To author or revise: edit the seed JSON (format =
the import shape: `slug`, `title`, `prompt` markdown, optional copyable
`inputs`, `fields` of `text`/`mcq`/`code`; MCQ `correct_choice` stays
server-side and drives the projector's "Reveal answer"), let the colocated
seed tests check it (`web/src/lib/class/questions.test.ts` parses the bank and
pins the verified answers), deploy, then in the **Questions** tab click
**Import starter bank (seed)**. Import upserts **by slug** — existing slugs are
updated, new ones appended, nothing is ever deleted or archived by the seed
path — and past sessions are unaffected (content snapshots at open). The
Questions-tab editor remains right for ad-hoc, same-day items; anything worth
keeping across terms belongs in the seed file (use export → paste into the
JSON if it was born in the editor). Note the copy rules on `/class`: the
prompt is copy-blocked, the `inputs` box is the one copyable region — put
anything students must paste (e.g. Module 1's agent run prompt) in `inputs`.

## 2. Advance / verify quizzes (weekly sanity check)

Normally automatic, two layers: the advance **self-heals when a student opens
the quiz** — a behind-schedule section is advanced on the spot — and the
`advance-sections` cron (class-aligned daily fires — `web/vercel.json`) is the
backstop for sections nobody opens (Hobby cron timing is ±59 min). Both move
each real section to the quiz its schedule says, at `quiz_date @ section
meeting time` (Pacific). Forward-only, idempotent; every change lands in
`quiz_change_log`; heartbeat in `cron_health`. The **Overview** tab's *Ops
health* card surfaces the cron heartbeat (red when errored or stale >36 h), the
last five quiz changes, and a warning for any section whose schedule can't
resolve.

To verify: `/admin` → **Quizzes** → each section shows *Current* vs *Schedule
says* with a ⚠ on divergence. **Set to scheduled** fixes a lagging section; the
manual override picker sets any quiz explicitly. The homework week follows the
quiz automatically (same `current_module_id`).

Schedule changes: edit `data/quiz_schedule.csv` → `uv run seed_core.py`
(idempotent; never touches current quizzes).

## 2a. Signed-out landing page control

Where a **signed-out** visitor lands at `/` (signed-in students go to `/hw`,
instructors to `/admin` — this knob never affects them). Set it in `/admin` →
**Overview** → *Landing page (signed out)*. Three options (any instructor scope
may set it — it's a benign global):

- **Auto** (default) — `/setup` through **week 1**, then `/hw` from week 2. The
  cutover date is `SETUP_LANDING_UNTIL_ISO` in `web/src/lib/core/term.ts` (bump
  it with the rest of the term config each year). The control shows what Auto
  resolves to today.
- **Setup** — force every signed-out visitor to the public setup guide. Use it
  if you open enrollment early or want the setup pathway front-and-center longer.
- **Homework** — force `/hw` (with its inline sign-in card). Use it once the
  class is past onboarding and you want returning students to land on the hub.

Stored in `app_settings.landing_mode` (no deploy needed; takes effect on the
next `/` visit). `/setup` and `/hw` stay reachable by direct URL in every mode.

## 2b. Sample-quiz sizing (S × E → R)

Each weekly quiz is served to students as a ladder of **sample quizzes** —
small, real-quiz-shaped chunks. Three factors govern it, per quiz:

- **S — questions per sample.** The seed value is the sum of the module's
  `draws` counts in `data/quiz-NN.json` (seeder-owned
  `modules.required_count`); the admin card can override it per quiz
  (`sample_size_override`) without re-seeding.
- **E — expected samples** (`modules.expected_samples`, default 6). Completing
  the first E samples is what counts for participation; everything after is
  extra practice.
- **R = min(S × E, pool size)** — the participation target. Done-state,
  nudges, meters, and roster denominators all use R; a pool smaller than
  S × E caps the target honestly instead of demanding the impossible.

**Where each factor lives.** S's seed value comes from the authoring file via
`seed_questions.py` (re-seeding recomputes it); the two runtime knobs —
override and expected samples — are app-owned `modules` columns that
re-seeding never clobbers, set from `/admin` → **Quizzes** → the **Sample
quiz settings (per quiz)** card. No deploy, no re-seed; live attempts
re-chunk on their next load (a client already open recomputes on reload).

**Reading the card.** Per quiz it shows the seed sample size, the override,
expected samples, the pool size, the displayed required-total (that quiz's
R), and **"supports K samples"** — K = ⌈pool ÷ S⌉, the most samples the bank
can actually fill. A visible warning appears when K < E: the settings are
accepted, but students are shown and targeted at K samples ("of K", not "of
E") until the pool grows. POST rejects only nonsense (E outside 1..50,
override outside 1..200).

**Quiz 1's override is a legacy-bank shim.** Quiz 1 carries
`sample_size_override = 2` so the legacy converted bank (whose Σ draws is
the old whole-homework size) serves 2-question samples. **CLEAR the override
when quiz 1's new per-sample bank finally seeds** — after cutover the seed's
own `required_count` IS the sample size and the shim is stale.

**The bank-cutover weld (do these together, per module).** A new per-sample
bank shrinks Σ draws from "the whole homework set" to "one sample" — so
seeding it alone, with `expected_samples` still 1, silently collapses R to a
couple of questions. Per-module cutover is ONE step: seed the new bank **and**
raise expected samples to 6 (and clear any override) via the admin card. The
seeder now warns when it sees this shape (existing `expected_samples` = 1 and
incoming Σ draws smaller than the DB's `required_count`) — treat that warning
as "go set the card now". Decision record:
`development/shared/SAMPLE_QUIZZES_PLAN.md`.

**Re-pulls recompute.** `pull_responses.py` / `export_grades.py` derive
`is_homework` from the settings **at pull time** — re-pulling grading copies
after an S/E change can re-classify which items count as homework, so a
historical pull and a fresh one may differ. Pull, grade, and record from the
same settings state.

## 3. Homework week: edit + clone repo

Distribution is **clone-only** — each week has ONE shared course repo students
clone. There is no per-student provisioning (that subsystem was deleted).

**Edit the week** — `/admin` → **Homework** → section → expand the week
(1–13; rows exist with sensible defaults): **clone repo** (`ORG/REPO`; blank =
manual/CLI week), instructions (markdown), due items. **Copy to my other
sections** clones one week's config across your sections. `/hw` renders a
stepwise copy-paste block (`cd ~/dso576` → `pwd` check → `git clone …` →
`cd <repo>` → `code .`) + GitHub link + Download-ZIP link + instructions + due
items.

- **Conventional repo name = the week's slug.** Week N's repo is
  conventionally `<org>/<slug>` — the slug list is `WEEK_SLUGS` in
  `web/src/lib/hw/homework.ts` (source of truth: `../course_contents/modules/`,
  e.g. week 3 → `03-frame`). The admin repo field shows a per-week placeholder
  (`e.g. USC-DSO-576-PS/03-frame`) + a hint; nothing is auto-filled.
- **Week-1 repos already exist** (empty placeholders): `USC-DSO-576-PS/01-onboard`
  and `USC-DSO-576-YA/01-onboard`, and `hw_weeks.clone_repo` for quiz 1 is set
  on all 5 sections. For each future week, create the `<org>/<slug>` repo and
  set its `clone_repo` in the Homework tab (PS sections → PS org, YA → YA org).
- Weeks 1–2 are **public** repos (any student can clone/download); from the
  **flip** (~week 3) the course repos are **private** and students must be in
  the org — see §8.
- The `/hw` private-week note: "Repo or ZIP not loading? You must be signed in
  to GitHub and have accepted your org invite (github.com/notifications) — still
  stuck? email your instructor."

## 4. Pre-term account setup (calendared ~1 week out)

The whole desk runs on the USC laptop. Inputs and outputs (mapping, merge CSV,
cards, lookup sheets, code packs) are USC OneDrive/laptop artifacts — **never
committed, never uploaded elsewhere**.

**Two ways to put a code in a student's hands — pick ONE per term:**

| | §4.1 roster mint (`mint_accounts.py`) | §4.6 card pack (`provision_codes.py`) |
|---|---|---|
| Input | official roster + OneDrive mapping | nothing — just a count per section |
| Delivery | Outlook mail-merge, one email each | printed cards handed out at lecture 1 |
| handle↔person | recorded in the OneDrive mapping | **not recorded anywhere** |
| Week-1 chase | possible (join handle→mapping) | not possible (nobody knows whose is whose) |
| Leftovers | none | unclaimed accounts to prune after add/drop |

They are **mutually exclusive**: `mint_accounts.py --sync` hard-stops on any DB
account with no mapping row, so a term that starts with a card pack cannot
later be reconciled against a roster (see §4.6).

### 4.1 Mint accounts from the roster

1. Export the official roster (name, USC email, section) to a CSV on the USC
   laptop.
2. Dry-run the mint (prints the change plan; writes nothing):
   ```bash
   uv run mint_accounts.py --roster ROSTER.csv --mapping MAPPING.csv
   ```
   - The **mapping file lives on USC OneDrive ONLY** (columns:
     `name,email,section,handle,status` — **never codes**). On the first mint
     it doesn't exist yet; the script creates it on `--apply`. Rows are never
     removed — a drop flips `status` to `dropped <date>`.
   - Roster column autodetection can be overridden with `--col-name`,
     `--col-email`, `--col-section`. The section value is matched to
     `sections.section_number` (`data/sections.json`) or accepted as a section
     id.
3. Read the plan (mints / moves / reactivations / drops / unchanged), then
   execute:
   ```bash
   uv run mint_accounts.py --roster ROSTER.csv --mapping MAPPING.csv --apply
   ```
   On `--apply` the DB receives handle + section + `created_on` + a fresh code,
   the mapping is updated, and the output artifacts are written.

### 4.2 Deliver codes by mail-merge

- `--apply` writes the **mail-merge CSV** to `scripts/out/merge/merge.csv`
  (override with `--merge-out DIR`) — columns `email, handle, code,
  instructions`. Point `--merge-out` at a designated laptop folder.
- Mail-merge it from **USC Outlook**, one email per student. **Subject line
  EXACTLY: `DSO-576 access code`** (that constant string is reused verbatim in
  the sign-in panel, `/help`, and the week-1 slide — "search your USC inbox for
  DSO-576"). Land it **≥3 days pre-term**.
- The email body should carry TWO links: the sign-in URL and
  `<URL>/setup` ("Set up your laptop before week 1"). *(The script's
  `instructions` column names the sign-in step but does not include the
  `/setup` link — add it in your Outlook template.)*
- **Delete the merge CSV as soon as the Outlook Sent count is verified against
  the row count.** (Transient copies allowed: the merge file until send
  verification, and USC Outlook Sent Items — a USC system, fine.)
- **Re-mint deliveries use a distinct subject**: "Your NEW DSO-576 access code
  — the old one no longer works". The lost-code panel tells students "use the
  newest email if you have more than one".

### 4.3 Printed code cards + lookup sheets

- `--apply` writes a **code-card file** (`scripts/out/code_cards.txt`) — one
  block per **never-signed-in** account (`first_login_on IS NULL`), carrying
  name + section (outside/handout matching), handle, code, and the sign-in URL
  (`--sign-in-url`, default `https://dso576.vercel.app`). Print these only for
  not-yet-activated accounts, not the whole class. Custody: **locked bag,
  minimal copies; shred leftover cards after week 2.** Hand out at lecture 1
  with an **ID check**.
- `--apply` also writes per-section **lookup sheets**
  (`scripts/out/lookup/<section>.txt`, handle↔name in both sort orders). Share
  each instructor's sections with them via USC OneDrive so the co-instructor
  can run her own account desk. Shred at term end.

### 4.4 Day-before reminder

Email the class: "bring your code — you'll use it in lecture 1" (and check junk/
quarantine for the `DSO-576 access code` email).

### 4.5 Brightspace items + the public setup pathway

- **`/setup` is fully PUBLIC and code-optional.** Students can complete the whole
  laptop-setup pathway the moment the term site is up, *before* any access code
  has been delivered. Sign-in is offered on the setup "Sign in & find your course
  material" chapter but never required; the code is only needed later for the
  practice quiz and in-class work. Setup does NOT clone a course repo — Stage 6
  clones the **public setup TEST repo** `pengshi-usc/00-setup`
  (`SETUP_TEST_REPO` in `web/src/content/site.ts`) purely to prove the toolchain
  (`uv sync` → `uv run hello.py` → `bash check_setup.sh`). That repo already
  **exists and is verified** — no per-term "CONFIRM the repo constant" step
  remains. Real course material is per-section and lives on `/hw`.
- **Create the Pre-Course Survey in USC Qualtrics** (the one survey that
  replaces the old in-app profile + the separate GitHub-username survey). It
  moved off Brightspace to Qualtrics 2026-08-14; USC Qualtrics is a USC system,
  so this is a channel change, not a FERPA question — the survey data still
  never enters this app. It collects each student's **preferred name and
  background, project preferences, and GitHub username** (the username drives
  the org invites at the week-3 flip, §9). The setup guide's "Answer the
  Pre-Course Survey" chapter — **chapter 8** as of 2026-08-16, after the whole
  install pathway and just before the sign-in finish line, so it reads as the
  last thing a student owes rather than a detour mid-install — **deep-links the
  form**, so it must be published and open to responses before the site goes
  live. Keep it named **"Pre-Course Survey"**
  everywhere (setup guide, `/help`, this runbook).
- **PER-TERM: reissue the form and update the URL.** The deep link is
  `PRE_COURSE_SURVEY_URL` in `web/src/content/site.ts` — one constant, one edit.
  Ship a new term with last term's link and you collect this term's answers into
  last term's response set. Open the URL yourself once after deploying: an
  unpublished or closed Qualtrics form still returns a page, just not the form.
- Other pre-term Brightspace items are unchanged (per-week Complete/Incomplete
  artifact assignments; §9) — Brightspace remains the weekly-artifact and
  gradebook channel; only the Pre-Course Survey moved.

### 4.6 Pre-provisioned card packs (the roster-free alternative)

`provision_codes.py` mints a POOL of unassigned accounts per section — handle +
code attached to nobody — so cards can be handed out at lecture 1 with no
roster, no mapping file, and no record of who took which card.

```bash
cd scripts
uv run provision_codes.py --count 65                 # dry run: the plan, no writes
uv run provision_codes.py --count 65 --apply         # mint + write the pack
uv run provision_codes.py --count 10 --sections ya_a --apply --out out/topup.csv
```

- Writes ONE CSV — default `scripts/codes-<today>.csv`, columns
  `section_id, section_number, section_label, handle, code` — grouped by
  section, **shuffled within each section**, code in `XXXX-XXXX-XXXX` form.
- The file matches the `**/scripts/codes*.csv` gitignore rule: it holds live
  credentials, so it stays a laptop/OneDrive artifact and is **never committed**.
  It is also the ONLY offline record of the pack (a lost code is otherwise
  recoverable only one at a time via the admin Accounts tab's Reveal) — hence
  the script refuses to overwrite an existing `--out` file, and writes the CSV
  inside the DB transaction so a failed write rolls the accounts back.
- Only ADDS accounts: re-running tops a section up. Existing counts are printed
  in the plan.
- Cut the CSV into cards (mail-merge to labels, or print and cut) and hand them
  out at lecture 1. **No ID check is needed** — a card carries no identity — but
  each student must take exactly one; a claimed card is that person's account
  for the term, and there is no recovery path if they lose it (issue a new card
  and the old account is simply abandoned).

**Consequences to plan for:**

- **No week-1 chase.** "Never signed in" no longer means "delivery failed" — it
  means the card was never claimed. The delivery-failure detector (§5) does not
  apply to this mode.
- **Ghost accounts skew the at-risk export.** Every unclaimed account looks like
  a student with zero participation in `export_accounts.py` and the Accounts tab.
  **After the add/drop deadline, prune them** (never-signed-in, non-preview
  only — check first, then delete):
  ```bash
  psql "$DATABASE_URL" -c "select section_id, count(*) from accounts
    where first_login_on is null and preview_owner is null group by 1 order by 1;"
  psql "$DATABASE_URL" -c "delete from accounts
    where first_login_on is null and preview_owner is null;"
  ```
  Codes cascade with the account. Shred the corresponding cards.
- **`mint_accounts.py --sync` will hard-stop** on every provisioned account
  ("orphan DB account — not in the mapping"). Do not mix the two modes in one
  term.

## 5. Day-1 checklist

- [ ] Bring this section's **unclaimed card pack** to lecture 1; claim point
      before class / at the break with an **ID check**. *(Roster mode, §4.3.
      In card-pack mode (§4.6) the pack is the section's whole pool and the
      cards carry no identity — hand one to each student, no ID check.)*
- [ ] **Open session 1's live question with the warm-up toggle ON** (it doesn't
      count toward participation — §1). Counting starts session 2.
- [ ] Tell students the login is the **code only** (not the handle), from the
      `DSO-576 access code` email; "sign in on your laptop AND phone now."

### Week-1 chase (the delivery-failure detector)

Bounced/junked/unread merge emails are otherwise silent. After lecture 2:
1. Accounts tab → **Never signed in** filter (or `export_accounts.py` — the
   chip is a column).
2. Join the never-signed-in handles to the OneDrive mapping.
3. Chase by email / in person; hand a printed card if needed.

## 6. Roster churn (weekly or as-needed)

`mint_accounts.py --sync` does a **three-way reconciliation** (roster ↔ mapping
↔ DB) FIRST, then mints new people, applies section moves, and lists drop
candidates:

```bash
uv run mint_accounts.py --roster ROSTER.csv --mapping MAPPING.csv --sync           # dry run
uv run mint_accounts.py --roster ROSTER.csv --mapping MAPPING.csv --sync --apply
```

- **Hard stops** (repair items — nothing changes until fixed): an orphan DB
  account (a handle with no mapping row — e.g. an unrecorded emergency Add:
  adopt it into the mapping or delete it) and an active mapping row with no DB
  account (re-mint via `--rebuild` or mark it dropped).
- **No drop deletions until after the USC add/drop deadline.** Plain `--sync`
  only *flags* drops in the mapping (`status → dropped`); an extra pseudonymous
  account is harmless, and churn-window deletions destroy history for re-adds.
  After the deadline, add `--apply-drops` to actually delete flagged accounts:
  ```bash
  uv run mint_accounts.py --roster ROSTER.csv --mapping MAPPING.csv --sync --apply --apply-drops
  ```
- **Reactivation**: a re-appearing dropped person is reactivated under the
  **same handle** (fresh code), not re-minted.
- **Mass-change guard**: if moves+drops exceed ~10% of a section it refuses
  without `--force` ("a wrong section column shows up here as mass moves —
  answer N"). Read the plan before overriding.

## 7. Lost codes desk

The app **never shows a student their access code** (Peng, 2026-07-27) — there
is no in-app self-reveal. Recovery is one of two paths:

- **The student searches their USC email** for "DSO-576 access code" (junk /
  quarantine included; newest wins).
- **Otherwise** the student asks their instructor (in person / from their USC
  email): lookup sheet → Accounts tab → **Reveal** (masked by default — the only
  place a code is ever displayed) or **Re-mint** (confirm — the old code AND any
  session cookie built on it die instantly). Instructors handle their own sections.
- **Emergency in-person add** (a student with no account at all): Accounts tab
  → **Add** (emergency mint). The UI copy says to **record the student in the
  mapping immediately**; the next `--sync` reconciliation hard-stops if you
  don't (unmapped DB account = repair item).

## 8. Weekly rhythm (Monday checklist)

1. **Glean** (the recovery point): `uv run export_accounts.py` →
   `scripts/out/accounts.csv`, then **copy it to USC OneDrive**. This is the
   only durable record (RPO = last glean; there are no DB backups — §11).
2. **At-risk triage** (do it in the UI at a glance, export for outreach):
   - Accounts tab → **At-risk filter** (union of concerning signals,
     most-signals-first) for a pre-class / mid-office-hours read.
   - For outreach: the at-risk export + mapping join + Outlook mail-merge.
   - **Homework non-submission is no longer visible in-app** — check it in the
     **Brightspace per-section Complete/Incomplete artifact view** (each
     instructor checks their own sections). Fold that into the triage.
3. **Quizzes** glance (§2, no ⚠), **Overview** feed for struggling check-ins.
4. Before class: prepare/open the live question (§1).

## 9. GitHub: readiness, the flip, invite waves

Working with git/GitHub is a **course learning requirement**; distribution is
GitHub-only (no Brightspace content mirror). GitHub identity never enters the
app — usernames live in the Qualtrics survey and org membership, under the
student's control (a course-only/pseudonymous GitHub account is explicitly fine).

### Weeks 1–2 (drive readiness through the graded rhythm)

- Due items include "create your GitHub account" and "submit the **Pre-Course
  Survey**" (which carries the GitHub username — §4.5; authored text, zero code).
- The **week-2 graded Brightspace artifact IS the GitHub-readiness evidence**
  (e.g. a screenshot of a fork / `git remote -v`; Complete/Incomplete) — it
  assesses the git objective AND verifies account + git use ≥1 week before the
  flip.
- **Survey non-submitter chase comes FROM QUALTRICS** — `github_invites.py`'s
  chase list only sees students who submitted a username in the Pre-Course
  Survey, so the never-submitted cohort has to come from the survey tool itself.
  Qualtrics has no Brightspace-style "non-completion" view: it reports
  *responses*, not *who owes one*. Export the responses, then **subtract that
  roster from the enrolled roster** (the OneDrive mapping) to get the chase
  list. An anonymous-link form gives you no identity to subtract on, so the
  form MUST ask for the student's USC email/ID as a required question — check
  that before the term opens.

### The flip (~week 3, on a week boundary)

≥2 weeks' runway; the Pre-Course Survey (carrying the GitHub username) is due
before the flip; released public weeks stay public through their due date. Run the invite waves from the USC
laptop (needs `GITHUB_INVITE_TOKEN` — a fine-grained PAT with org-members
admin; never the DB):

```bash
uv run github_invites.py --survey SURVEY.csv --org USC-DSO-576-PS            # invite wave
uv run github_invites.py --survey SURVEY.csv --org USC-DSO-576-PS --resend   # re-send expired (invites lapse in 7 days)
uv run github_invites.py --survey SURVEY.csv --dry-run                        # username FORMAT check, NO API
```

The script validates each username exists on GitHub, invites it, re-sends
expired invites, and reports accepted / pending / invited / invalid (the
pending+invalid lists are your chase list).

### Late adds

Collect the GitHub username at code hand-off and invite same-day:

```bash
uv run github_invites.py --org USC-DSO-576-PS --username theirname
```

### The bounded bridge valve (the ad-hoc fallback)

For a student stuck on a private repo, the fallback is **temporary and
bounded**, not an alternate path:

- **At most ONE bridge email per week per section** — the chase list as BCC,
  that week's zip attached (one action, not N).
- Any student's bridge ends after **one week** ("in the org by next week").
- **Log each bridge use as an at-risk signal** in the weekly triage. Repeated
  use → outreach candidate.

## 10. PII scrub (FERPA remediation on discovery)

When a student reports (or you discover) personal details in an answer /
check-in / reflection — theirs or a classmate's:

- **Redact = content-clear, never row-delete.** From the dossier
  (`/admin/account/[id]`): per-row **redact** blanks the check-in `message` /
  the in-class response / (for open quiz parts) **clear-answer**. The row and
  its `submitted`/committed flags stay, so **redaction never costs
  participation credit**. Clear-answer also drops the cached AI feedback for
  that answer.
- The syllabus invites students to report accidental disclosure for deletion.

## 11. Office hours + the targeted-request caution

- **Office-hours flow**: the student never has to show you anything — they don't
  see their own handle. You identify them from your **paper lookup table**
  (name↔handle) and **find-by-handle** on the Accounts tab → dossier (check-in
  history, latest quiz answers + AI feedback + re-evaluate, in-class history
  incl. reflections, participation, instructor-note editor). The instructor-note
  editor carries the hint "handles only — no names; this text is stored outside
  USC systems."
- **Targeted-request caution** (plan §1.2 operational corollary): the
  de-identification determination holds only because no outside party can map a
  handle to a person. **Never fulfill a request like "show me S-XXXXXX's work"
  for someone who plausibly knows whose handle it is** (a classmate, a TA
  without a need-to-know). Legitimate identity work goes through the OneDrive
  mapping under your control.

## 12. Backups — NONE by policy

There is **no database backup** (`db-backup.yml` deleted; no reliance on
Supabase backups). The only durable record is the **weekly OneDrive glean**
(§8) — RPO = the last glean. The safety net is policy: a lost week is credited
to everyone (the syllabus participation-flexibility clause), keeping the app's
records low-stakes by construction.

- **Catastrophic DB loss** (login is bricked, not just records lost): rebuild
  all accounts from the mapping with the SAME handles + fresh codes, then one
  mail-merge (~a day's outage + one credited week; participation continuity
  comes from the gleans):
  ```bash
  uv run mint_accounts.py --mapping MAPPING.csv --rebuild            # dry run
  uv run mint_accounts.py --mapping MAPPING.csv --rebuild --apply    # recreate + emit merge.csv
  ```
- **Ad-hoc `pg_dump`** is allowed **only immediately before a risky migration**,
  on the USC laptop only, with a stated **deletion deadline** at creation. Do
  not enable Supabase PITR. (Supabase Pro, if capacity forces it, includes
  non-optional ~7-day platform backups that age out days after the term
  purge — that is fine and out of our control.)

## 13. End of term — the ordered close-out (IRREVERSIBLE)

The purge is irreversible and there are no backups, so **run and verify exports
before purging**, in this order:

1. Final exports: `uv run pull_responses.py --all`, `uv run export_grades.py
   --all`, `uv run export_accounts.py`.
2. **Verify they're readable on OneDrive** (copy them over and open them).
3. Join with the mapping → **grades into Brightspace**.
4. Purge the DB (dry-run first; `--apply` prompts for the confirm phrase
   `purge the term`):
   ```bash
   uv run purge_term.py            # DRY RUN — prints the plan
   uv run purge_term.py --apply    # execute (type: purge the term)
   ```
   It truncates the enforced set minus `accounts` (access_codes, attempts,
   attempt_items, icw_submissions, account_checkins, eval_cache), deletes all
   non-preview accounts (codes cascade), and keeps the two preview rows with
   fresh codes + NULLed notes.
5. Verify: `uv run check_deident.py`.
6. **Remove student org members** from both GitHub orgs.
7. Shred lookup sheets + leftover cards.
8. The DB is now clean for next term's mint.

## 14. Deploy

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
  `OPENROUTER_API_KEY`, `CRON_SECRET`. **No GitHub env vars** — per-student
  provisioning is gone; `GITHUB_PROVISION_TOKEN` / `GITHUB_TEMPLATE_REPO` /
  `GITHUB_REPO_OWNER` are dead (as are `INTERNAL_API_SECRET` / `QUIZ_APP_URL` /
  `GITHUB_REPO_PREFIX` / `GITHUB_PAT`) — do not re-add. The offline
  `github_invites.py` uses its own local `GITHUB_INVITE_TOKEN`, never in Vercel.
- **Crons**: `web/vercel.json` declares the ONLY cron — `advance-sections`,
  class-aligned daily fires. Hobby precision is ±59 min, so the cron is only
  the BACKSTOP — the advance self-heals when a student opens the quiz (§2).
- **Schema state**: apply any pending migration via `DATABASE_URL`, then run
  **both** `uv run check_rls.py` **and** `uv run check_deident.py`, and stamp
  the migration's `applied:` marker before deploying code that needs it. The
  FERPA cutover is `db/migrations/202614_deidentify.sql` — confirm its marker
  is stamped before treating the pseudonymous schema as live.

## 15. Deploy env secrets

Where every secret lives, whether it expires, and what breaks when you rotate
it. "Vercel" = the `dso576` project's env vars (template: `web/.env.example`);
"local `.env`" = the gitignored repo-root `.env` the scripts read (template:
`.env.example`).

| Var | Where set | Expiry | Rotation blast radius |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel + local `.env` | none | Not a secret (project URL). |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel | none (until rotated in Supabase) | ALL server-side data access — rotate in Supabase, update Vercel, redeploy. |
| `SESSION_SECRET` | Vercel | none | **Signs out everyone at once.** Rotate outside class hours. |
| `ADMIN_PASSWORD` / `_PS` / `_YA` | Vercel | none | Only that admin login. |
| `OPENROUTER_API_KEY` | Vercel + local `.env` | none | Open-part AI grading fails until updated. Also a **GitHub Actions repo secret** for the weekly `llm-slug-check` workflow. |
| `CRON_SECRET` | Vercel | none | A mismatch silently stops `advance-sections` (watch `cron_health`). |
| `GITHUB_INVITE_TOKEN` | local `.env` only (USC laptop) | **YES — fine-grained PAT; created fresh for invite waves and revoked after.** | `github_invites.py` only; nothing in the app. Never put it in Vercel. |
| `DATABASE_URL` | local `.env` only (never Vercel) | none (rotates with the DB password) | Offline scripts only; the deployed app is unaffected. |

## 16. Preview mode — see the app as a student

You have a persistent **preview account** ("Peng (preview)" / "Yeganeh
(preview)", handles `S-PREVWP` / `S-PREVWY`; the super-admin login can drive
either). It's a real account row, so everything works — but **nothing it does
counts anywhere** (the live monitor marks its submissions "(preview)"). The
admin **Delete** action refuses preview accounts.

**Start a preview**: `/admin` → the **Preview as student** bar → pick a section
(any, incl. your co-instructor's) + a quiz override ("Follow section" or a
specific quiz) → **Start preview** (a new tab opens signed in as the preview
account; your admin session is untouched). **Reset a quiz attempt** deletes the
preview account's attempt so you can see a revised quiz fresh. **Exit preview**
from the banner.

## 17. Plan tiers — the upgrade schedule

Capacity analysis: `development/log/2026-07-08-capacity-analysis.md`. Free
tiers hold to ~150 students; the term runs up to 350 across 5 sections.

- **Vercel → Pro ($20/mo): upgrade NOW.** Hobby's 1M invocations/mo is exceeded
  ~4× at 350 students, and Hobby overage hard-pauses the feature ~30 days.
  Repo-side changes: NONE (same team/project/domain/env vars).
- **Supabase → Pro ($25/mo): needed during the term.** Decision rule: upgrade
  by end of week 2 unless dashboards say sooner — and immediately if class-time
  queries feel slow, egress pacing past ~60% mid-month, or DB past 400 MB. Hard
  ceiling: before November (DB size). Repo-side changes: NONE. The Nano→Micro
  compute change restarts the DB (~2 min) — do it outside class hours.
  **Supabase Pro adds ~7-day platform backups; that is fine (they age out after
  the term purge) — do NOT add PITR, and do not build a backup workflow: no
  backups is the policy (§12).**
- **Dashboards** (weekly weeks 1–3, then monthly): Vercel
  https://vercel.com/peng-shi-s-projects/~/usage; Supabase
  https://supabase.com/dashboard/org/_/usage. Free-tier gotcha until upgraded:
  Supabase Free pauses projects after ~1 week of inactivity.

## 18. Next term / new instructor

Next-term checklist (all four move together — a unit test fails if term.ts
moves and the code fallback doesn't):

1. `web/src/lib/core/term.ts` — bump `TERM_FALL_YEAR` + `TERM_START_ISO`.
2. `data/quiz_schedule.csv` — new quiz dates, then `uv run seed_core.py`.
3. `data/calendar.csv` — new session dates, then `uv run import_core.py`.
4. `web/src/lib/quiz/schedule.ts` `SCHEDULE` (the empty-DB fallback) — the same
   new dates.

Then run the pre-term account setup (§4). The DB is already clean if you ran the
end-of-term purge (§13).

Adding an instructor: append the id to `INSTRUCTOR_IDS` in
`web/src/lib/core/instructors.ts`, set `ADMIN_PASSWORD_<ID>` in Vercel, and add
the `instructors` DB row (`data/instructors.json` → `seed_core.py`). No
handle-space implications — just mint that section's accounts into it. Full
walkthrough in [EXTENDING.md](EXTENDING.md) §2.

## 19. Calendar edits

The calendar is CSV-owned, per section:

1. Edit `data/calendar.csv` (columns:
   `section_id,sort_order,session_label,date_text,unit,note`).
2. `uv run import_core.py --dry-run` (validates), then `uv run import_core.py`.
   Calendar sync is a **per-section replace**: only sections present in the CSV
   are touched.
3. Pull the live state back into a file: `uv run export_core.py` →
   `scripts/out/calendar.csv`.

Sections may diverge (that's the design) — edit just that section's rows.
(`import_core.py` no longer reads or writes `enrollment_open` — that column was
removed by the de-identification migration.)

## 20. Quiz content: seed, hand off, export (parts model)

Quiz content is file-owned — ONE authoring file per module,
`data/quiz-NN.json` (markdown prompt + parts carrying their answer keys
inline). Editing walkthrough: [EXTENDING.md](EXTENDING.md) §1.

- **Seed** (script): `uv run seed_questions.py --dry-run --module quiz-NN`
  validates (JSON Schema + the spec's semantic checks — no DB), then run
  without `--dry-run`; `--all` does every data file with a `"questions"` key.
  Re-seeding is idempotent; revisions self-invalidate (stale LLM-feedback cache
  dropped; an `answer_key` change re-grades already-committed auto parts).
- **Generating content — the handoff**: [QUIZ_BANK_SPEC.md](QUIZ_BANK_SPEC.md)
  is the self-contained authoring contract; for expanding a finalized sample
  set into a full bank use the reviewed prompt in
  [QUIZ_BANK_GENERATION.md](QUIZ_BANK_GENERATION.md) (dry-run only; Peng
  reviews the report, seeds, and previews — §16).
- **Exports** (script, see [ANALYTICS.md](ANALYTICS.md)):
  `uv run pull_responses.py --module quiz-NN` (per-account Markdown grading
  copies, handle-keyed) and `uv run export_grades.py --module quiz-NN`
  (`responses.csv` + `summary.csv`, scored `auto_parts_correct` /
  `auto_parts_total`).
### Replacing a module's bank (`--replace-bank`)

**Normal edits never need this.** Revising questions **in place under the same
`source` id** and re-seeding is the standard path — the upsert rewrites the
row, invalidates stale LLM feedback, and re-grades committed auto parts.
Reach for `--replace-bank` only when a bank must be replaced **wholesale**:
incoming sources collide with rows that are *different questions* (id reuse),
or the pool must genuinely shrink (e.g. a legacy converted bank giving way to
the authored one). Deleting rows is never an option — `attempt_items`
cascade-delete from `questions`, so a prune destroys student history.

```
uv run seed_questions.py --module quiz-NN --replace-bank
```

In ONE transaction it first **retires** every currently-active question of the
module — `retired_on` stamped with today's date and the `source` archived
under `zz-retired-<YYYYMMDD>-<id8>/` (freeing the id namespace) — then seeds
the incoming bank as fresh rows. Retired rows keep their uuid: existing
attempts and grading exports still render them; they simply stop being dealt
(every pool read filters `retired_on is null`). Requires migration
`202617_question_retirement.sql`; without it the script refuses with a clear
error before writing anything.

**One deliberate run per cutover.** Re-running retires the just-inserted bank
and re-inserts it — harmless to what students see (the pool ends up
identical), but each run accumulates another layer of archived rows, so don't
script it into a loop. Students' NEW attempts get the new pool; an attempt
opened before the cutover keeps its already-persisted pool (including
now-retired questions) — that's by design, history is never rewritten.

Pair it with the §2b weld: clear any `sample_size_override` and set expected
samples on the admin card in the same operation.

- **Legacy-content cutover** (one-time, per module): today's `quiz-NN.json`
  files still carry machine-converted legacy questions on the synthetic
  routes `MCQ`/`R1`/`R2`. There is no converter step anymore — the 2025-era
  one-off (`convert_legacy_bank.py`, `parsers.py`) and its inputs
  (`data/banks/`, `data/mcqs-quiz-NN.json`) were deleted 2026-07-30; real
  banks are authored directly per
  [QUIZ_BANK_SPEC.md](QUIZ_BANK_SPEC.md) (generation handoff:
  [QUIZ_BANK_GENERATION.md](QUIZ_BANK_GENERATION.md), run in the
  course_contents repo). When a module's REAL bank lands, replace the file's
  content in ONE reviewed commit and cut over with `--replace-bank` (above),
  retiring the synthetic routes wholesale — and in the same step raise the
  module's expected samples to 6 and clear any sample-size override via the
  Quizzes tab's Sample quiz settings card (the cutover weld, §2b; the seeder
  warns if you seed without it). After the last module cuts over, delete the
  remaining legacy leftovers (`enrich_mcq_explanations.py`,
  `data/_module-template.json`) and drop the
  `legacy_choice_explanations_snapshot` table.
