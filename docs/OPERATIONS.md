# Operations — the professor's runbook

Everything here is doable from the admin console (`/admin`, default tab =
Live Class) unless it says "script". Scripts run from `scripts/`:
`cd scripts && uv sync` once, then `uv run <script.py> [flags]`; they read
`DATABASE_URL` (and friends) from `scripts/.env` or the repo-root `.env`.
Every script has `--help`; the minter and purge scripts are **dry-run by
default** and execute only with `--apply`.

**The app is pseudonymous, and this repo holds no identities.** An account is a
public **handle** (`S-` + 6, e.g. `S-K4M7X2`) + a secret **access code** (12
chars, `XXXX-XXXX-XXXX`), provisioned as anonymous pairs before term (§4).
Students are TOLD their handle (they see it in the "Logged in" menu, on `/me`
and on the setup page) — it is their name in this app; the code is never shown
in-app. Which student holds which pair is recorded **by you, on USC systems,
outside this repo** — there is no roster import and no mapping file here.
There is no self-signup.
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
   **handles** (click-to-copy; put a name to one from your own handle↔student
   record, or just ask — students can read their handle off the app). **+1/+2/+5 min** to extend, **Close now** to end early.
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

Normally automatic, two layers.

1. **Request-time self-heal — this is the guarantee.** `/api/auth/me` (hit on
   every navigation), `/api/hw` and `/api/quiz/attempt` each recompute the
   target from the schedule *as the request is served* and advance a
   behind-schedule section on the spot, then answer from the advanced value. So
   a student who opens `/quiz` or `/hw` at the exact minute class starts gets
   the NEW set from that very request — no reload, no waiting for a cron. The
   compare is minute-resolution Pacific wall clock, so 12:29:59 still serves the
   old set and 12:30:00 serves the new one (pinned by `advance.test.ts`).
2. **The `advance-sections` cron is a backstop**, for sections nobody opens —
   it keeps the admin **Quizzes** tab honest before the first student arrives.
   `web/vercel.json` runs it **every 5 minutes on weekdays, 15:00–23:59 UTC**,
   which covers all four class start times in both PDT and PST with margin.
   (It was eight fixed UTC entries — four class times × two DST offsets —
   because Hobby crons only fired within the hour. Pro schedules to the minute,
   so one rule replaces all eight and nothing has to be re-derived when a class
   time or a DST rule changes. Worst case a section nobody has opened is at most
   5 minutes stale, and students never see that staleness because of layer 1.)

**The rule (Peng, 2026-08-17): practice set N is live between Quiz N-1 and
Quiz N** — Quiz 0 is "first login", so set 1 is available from day one with
nothing blocking it. Concretely, at `quiz_date @ section meeting time`
(Pacific) — the moment Quiz N is TAKEN — a section moves to set **N+1**,
because Quiz N closes module N and set N had to be done before it. Week N's
homework is due at Quiz N's start for the same reason. The last set is clamped:
there is no set 14.

*(Until 2026-08-17 both layers moved a section to set N at Quiz N's meeting, so
set N only opened as the quiz began — for quizzes 2-13 the required practice
could not be completed before its quiz at all. Week 1 hid it, because the floor
serves set 1 anyway.)*

Forward-only, idempotent; every change lands in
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
  `draws` counts in `data/ps-quiz-NN.json` (seeder-owned
  `modules.required_count`); the admin card can override it per quiz
  (`sample_size_override`) without re-seeding.
- **E — expected samples** (`modules.expected_samples`, default 6). Completing
  the first E samples is what counts for participation; everything after is
  extra practice.
- **R = min(S × E, pool size)** — the participation target. Done-state,
  nudges, meters, and Accounts-tab denominators all use R; a pool smaller than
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
manual/CLI week), optional **Gradescope assignment URL**, instructions
(markdown), and due items. It is safe to paste Gradescope's instructor
`/outline/edit` URL: the server stores only the student assignment root.
**Copy to my other sections** copies the repo, Gradescope link, instructions,
and due items across your sections. `/hw` renders a
stepwise copy-paste block (`cd ~/dso576` → `pwd` check → `git clone …` →
`cd <repo>` → `code .`) + GitHub link + Download-ZIP link + instructions + due
items. When `gradescope_url` is set, the deadline panel also shows a prominent
**Submit on Gradescope** link; blank/NULL means no link.

The deadline date follows the quiz that closes that homework module. The time
normally follows the section's quiz/class start; **all YA sections instead use
11:00 am**, including the 12:30 pm and 2:00 pm sections. This policy lives in
`web/src/lib/hw/deadline.ts` and changes only homework display/deadlines, not
quiz opening or section meeting times.

- **Conventional repo name = the week's slug.** Week N's repo is
  conventionally `<org>/<slug>` — the slug list is `WEEK_SLUGS` in
  `web/src/lib/hw/homework.ts` (source of truth: `../course_contents/modules/`,
  e.g. week 3 → `03-frame`). The admin repo field shows a per-week placeholder
  (`e.g. USC-DSO-576-PS/03-frame`) + a hint; nothing is auto-filled.
- **Week-1 repos already exist** (empty placeholders): `USC-DSO-576-PS/01-onboard`
  and `USC-DSO-576-YA/01-onboard`, and `hw_weeks.clone_repo` for quiz 1 is set
  on all 5 sections. For each future week, create the `<org>/<slug>` repo and
  set its `clone_repo` in the Homework tab (PS sections → PS org, YA → YA org).
- **YA Week 1 Gradescope** is assignment `8455924` in course `1364142`, applied
  to `ya_a`, `ya_b`, and `ya_c` by migration `202621_homework_gradescope.sql`.
- Weeks 1–2 are **public** repos (any student can clone/download); from the
  **flip** (~week 3) the course repos are **private** and students must be in
  the org — see §8.
- The `/hw` private-week note: "Repo or ZIP not loading? You must be signed in
  to GitHub and have accepted your org invite (github.com/notifications) — still
  stuck? email your instructor."

## 4. Pre-term account setup (calendared ~1 week out)

**This repo holds no identities.** An account is an anonymous pair — a public
handle (`S-` + 6) and a secret 12-char code. WHO holds which pair is decided by
you, outside the repo, on USC systems. There is no roster import, no
name↔handle mapping file, and no mail-merge tool here (the roster desk
`mint_accounts.py` was deleted 2026-08-17 for exactly that reason).

### 4.1 Provision the codes

Run the minter on the USC laptop, from `scripts/`:

```bash
uv run provision_codes.py --count 65                 # dry run: the plan, no writes
uv run provision_codes.py --count 65 --apply         # mint + write the pack
uv run provision_codes.py --count 10 --sections ya_a --apply --out out/topup.csv
```

- Writes ONE CSV — default `scripts/codes-<today>.csv`, columns
  `section_id, section_number, section_label, handle, code` — grouped by
  section, **shuffled within each section**, code in `XXXX-XXXX-XXXX` form.
- **Never commit that file.** It matches the `codes*.csv` gitignore rule: it
  holds live credentials, so it stays a laptop/OneDrive artifact. It is also
  the only offline record of the pack (a single lost code is otherwise
  recoverable one at a time via the admin Accounts tab's Reveal) — hence the
  script refuses to overwrite an existing `--out`, and writes the CSV inside
  the DB transaction so a failed write rolls the accounts back.
- Only ADDS accounts: re-running tops a section up. Existing counts print in
  the plan. Provision comfortably more than you expect to enrol.

> **Fall 2026 (live).** 325 accounts — 65 per section × 5 — were provisioned on
> **2026-08-17** into `scripts/codes-2026-08-17.csv`. That file **is** this
> term's official pack; every handle/code in it is live in prod.

### 4.2 Deliver a handle + code to each student

Delivery happens **outside this repo**: pair each student with one unused row
of the pack and email them both fields from USC Outlook.

- **Subject line EXACTLY: `DSO-576 Setup and Access Code`** — the app quotes this string verbatim on the
  sign-in card, `/me`, `/setup`, `/help` and the glossary so students can search
  their inbox for it. It lives in ONE place in the code,
  `CODE_EMAIL_SUBJECT` in `web/src/content/site.ts`; **if you change the subject
  you send, change that constant in the same breath** (a mismatch sends students
  hunting for an email that does not exist).
- Send **both** the handle and the code, and say what each is: the **handle**
  is their name in this app (they can see it any time in the "Logged in" menu
  or on `/me`, and should quote it when they email you); the **code** is their
  password, which the app never displays.
- Include TWO links: the sign-in URL and `<URL>/setup` ("Set up your laptop
  before week 1"). Land it **≥3 days pre-term**.
- **Keep your own handle↔student record on a USC system** (OneDrive/Outlook) —
  that record is what makes participation and practice-quiz credit
  attributable at grading time. It must never come back into this repo.
- **Re-sending is the whole recovery path.** A student who lost the email
  emails you from their USC address and you **send the same email again** — the
  app's lost-code panel says exactly that, and no new code is minted. If you do
  re-mint a code (Accounts tab → Re-mint, which kills the old one instantly),
  use a distinct subject: "Your NEW DSO-576 Setup and Access Code — the old one no longer works". The
  panel tells students "use the newest email if you have more than one".

### 4.3 Leftovers: prune after the add/drop deadline

Unclaimed accounts look like zero-participation students in the Accounts tab
and `export_accounts.py`. **Prune them EARLY — as soon as enrolment settles,
not just at the add/drop deadline.** The "Never signed in" chip is part of the
at-risk union, and the "Low participation" half is suppressed only while an
account is under ~14 days old: from ~two weeks after provisioning, every
unclaimed account carries TWO signals and sorts to the TOP of the
most-signals-first at-risk list — above genuinely struggling students, in the
week you most need that list. Until you prune, do the delivery chase from the
dedicated **Never signed in** filter rather than the at-risk list.

Check first, then delete:

```bash
psql "$DATABASE_URL" -c "select section_id, count(*) from accounts
  where first_login_on is null and preview_owner is null group by 1 order by 1;"
psql "$DATABASE_URL" -c "delete from accounts
  where first_login_on is null and preview_owner is null;"
```

Codes cascade with the account. Delete the matching rows from your pack CSV
so it keeps matching the DB.

### 4.4 Day-before reminder

Email the class: "bring your code — you'll use it in lecture 1" (and check junk/
quarantine for the `DSO-576 Setup and Access Code` email).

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
  never enters this app. It collects each student's **preferred name, USC
  email, GitHub username, Python and AI-agent experience, background, and what
  they want from the course** (the username drives the org invites at the
  week-3 flip, §9). The setup guide's chapter 8 — *"Introduce yourself"*
  (placed there 2026-08-16, after the whole install pathway and just before the
  sign-in finish line) — **deep-links the form**, so it must be published and
  open to responses before the site goes live. **`stages.ts` and `/help`
  describe what the form asks — RE-READ the live form and re-sync that copy
  whenever you reissue it** (the copy briefly described a course-orientation
  intro that was removed from the form on 2026-08-17). Keep the FORM named
  **"Pre-Course Survey"** wherever it is referred to by name (`/help`,
  glossary, this runbook).
- **PER-TERM: reissue the form and update the URL.** The deep link is
  `PRE_COURSE_SURVEY_URL` in `web/src/content/site.ts` — one constant, one edit.
  Ship a new term with last term's link and you collect this term's answers into
  last term's response set. Open the URL yourself once after deploying: an
  unpublished or closed Qualtrics form still returns a page, just not the form.
- Other pre-term Brightspace items are unchanged (per-week Complete/Incomplete
  artifact assignments; §9) — Brightspace remains the weekly-artifact and
  gradebook channel; only the Pre-Course Survey moved.

## 5. Day-1 checklist

- [ ] Have a few **spare handle+code pairs** from the pack on hand for
      students whose email never arrived (§7) — read them out or write them
      down; nothing to look up.
- [ ] **Open session 1's live question with the warm-up toggle ON** (it doesn't
      count toward participation — §1). Counting starts session 2.
- [ ] Tell students the login is the **code only** (not the handle), from the
      `DSO-576 Setup and Access Code` email; "sign in on your laptop AND phone now."

### Week-1 chase (the delivery-failure detector)

Bounced/junked/unread delivery emails are otherwise silent. After lecture 2:
1. Accounts tab → **Never signed in** filter (or `export_accounts.py` — the
   chip is a column).
2. Match those handles against your own delivery record (outside this repo) to
   see who they were sent to.
3. Chase by email / in person; re-send or hand over a spare pair if needed.

## 6. Enrolment churn (weekly or as-needed)

There is no roster reconciliation here any more (the three-way `--sync` desk
went with `mint_accounts.py`). Churn is three small, independent moves:

- **New student** — hand them an unused pair from the pack and email it (§4.2).
  Out of spares? Top the section up:
  ```bash
  uv run provision_codes.py --count 10 --sections ya_a --apply --out out/topup-ya_a.csv
  ```
  (`--out` must be a NEW file; the minter never overwrites a code file.)
- **Section move** — `/admin` → **Accounts** → the account's row → change
  section (super-admin scope). The handle and the code are unchanged.
  **⚠ A move REWRITES that student's in-class participation.** The held count
  is computed against the account's CURRENT section
  (`lib/class/participation.ts`), so after a move they lose credit for
  sessions they attended in the old section AND inherit a denominator of
  new-section sessions they could not have attended. Move during week 1 if you
  can; if you move someone later, note their pre-move rate from
  `export_accounts.py` first and adjust the participation grade by hand.
  (The session-level evidence export is immune to this: `pull_responses.py
  --inclass-sessions` keeps each session's **session-time** `section_id`, so
  the historical record survives the move — [ANALYTICS.md](ANALYTICS.md) §2.)
- **Drop** — nothing to do during the churn window; an extra pseudonymous
  account is harmless and deleting one destroys history if they re-add. After
  the add/drop deadline, prune the never-signed-in accounts (§4.3). For a
  student who DID sign in and then dropped, delete their row from the Accounts
  tab once you're sure.

Keep your own delivery record in step with each of these — it is the only thing
that ties a handle to a person.

## 7. Lost codes desk

The app **never shows a student their access code** (Peng, 2026-07-27) — there
is no in-app self-reveal. Recovery is one of two paths:

- **The student searches their USC email** for "DSO-576 Setup and Access Code" (junk / quarantine
  included; newest wins), then asks you to **send it again** if it isn't there —
  re-sending the same email is the primary fix, not a re-mint.
- **Otherwise** the student asks their instructor (in person / from their USC
  email). Ask them for their **handle** — the app shows it to them in the
  "Logged in" menu and on `/me`, and it is in their original email — then
  Accounts tab → find the handle → **Reveal** (masked by default — the only
  place a code is ever displayed) or **Re-mint** (confirm — the old code AND any
  session cookie built on it die instantly). If they can't get to the app at
  all, look the handle up in your own delivery record. Instructors handle their
  own sections.
- **Emergency in-person add** (a student with no account at all): Accounts tab
  → **Add** (emergency mint) hands you a fresh handle + code once. Note who got
  it in your own record — this app stores no names.

## 8. Weekly rhythm (Monday checklist)

1. **Glean** (the recovery point): `uv run export_accounts.py` →
   `scripts/out/accounts.csv`, then **copy it to USC OneDrive**. This is the
   only durable record (RPO = last glean; there are no DB backups — §11).
2. **At-risk triage** (do it in the UI at a glance, export for outreach):
   - Accounts tab → **At-risk filter** (union of concerning signals,
     most-signals-first) for a pre-class / mid-office-hours read.
   - For outreach: the at-risk export, matched to people against your own
     delivery record, then Outlook.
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
- **Survey non-submitter chase comes FROM QUALTRICS** — the invite block in
  *The flip* (below) only sees students who submitted a username, so the
  never-submitted cohort has to come from the survey tool itself.
  Qualtrics has no Brightspace-style "non-completion" view: it reports
  *responses*, not *who owes one*. Export the responses, then **subtract the
  respondents from your enrolled-student list** (your own record, outside this
  repo) to get the chase list. An anonymous-link form gives you no identity to subtract on, so the
  form MUST ask for the student's USC email/ID as a required question — check
  that before the term opens.

### The flip (~week 3, on a week boundary)

≥2 weeks' runway; the Pre-Course Survey (carrying the GitHub username) is due
before the flip; released public weeks stay public through their due date.

**Invites are a copy/paste shell block, not a repo script** (2026-08-17:
`github_invites.py` was deleted — a GitHub username is a real identity and this
repo handles none). Paste usernames straight from the Qualtrics export into the
block below and run it on the USC laptop. One-time setup:
`gh auth login` with an account that owns the org.

```bash
# ---- EDIT THESE TWO LINES ----------------------------------------------
ORG=USC-DSO-576-PS
USERS="octocat student-two student-three"     # space-separated, from the survey export
# ------------------------------------------------------------------------
for u in $USERS; do
  id=$(gh api "users/$u" --jq .id 2>/dev/null)
  if [ -z "$id" ]; then echo "NO SUCH GITHUB USER  $u"; continue; fi
  if gh api -X POST "orgs/$ORG/invitations" -F invitee_id="$id" >/dev/null 2>&1; then
    echo "invited              $u"
  else
    echo "not invited          $u (already a member, or already invited)"
  fi
done
```

Invitations lapse after 7 days; re-running the block re-invites anyone whose
invite expired (an active invite or membership just reports "not invited").

**The chase list** — who has been invited but hasn't accepted, and who is in:

```bash
ORG=USC-DSO-576-PS
echo "--- pending (invited, not accepted)"; gh api "orgs/$ORG/invitations" --jq '.[].login'
echo "--- members (accepted)";              gh api "orgs/$ORG/members" --paginate --jq '.[].login'
```

Subtract the survey's respondent list from your enrolled-student record to find
who never submitted a username at all — Qualtrics reports *responses*, not who
owes one.

### Late adds

Collect the GitHub username when you hand over their handle + code, and invite
same-day — the same block with a single name:

```bash
ORG=USC-DSO-576-PS
USERS="theirname"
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

- **Office-hours flow**: ask the student for their **handle** — the app shows it
  to them in the "Logged in" menu and on `/me`, and it was in their code email.
  Then **find-by-handle** on the Accounts tab → dossier (check-in
  history, latest quiz answers + AI feedback + re-evaluate, in-class history
  incl. reflections, participation, instructor-note editor). The instructor-note
  editor carries the hint "handles only — no names; this text is stored outside
  USC systems."
- **Targeted-request caution** (plan §1.2 operational corollary): the
  de-identification determination holds only because no outside party can map a
  handle to a person. **Never fulfill a request like "show me S-XXXXXX's work"
  for someone who plausibly knows whose handle it is** (a classmate, a TA
  without a need-to-know). Legitimate identity work goes through your own
  handle↔student record, under your control and outside this repo.

## 12. Backups — NONE by policy

There is **no database backup** (`db-backup.yml` deleted; no reliance on
Supabase backups). The only durable record is the **weekly OneDrive glean**
(§8) — RPO = the last glean. The safety net is policy: a lost week is credited
to everyone (the syllabus participation-flexibility clause), keeping the app's
records low-stakes by construction.

- **Catastrophic DB loss** (login is bricked, not just records lost): provision
  a FRESH pack and re-deliver it (~a day's outage + one credited week;
  participation continuity comes from the gleans):
  ```bash
  uv run provision_codes.py --count 65 --apply --out out/codes-rebuild.csv
  ```
  Handles do NOT survive this — the pack is new pairs, so every student gets a
  new handle and code, and your delivery record is rebuilt from the new pack.
  The gleaned `accounts.csv` keeps the OLD handles' participation history for
  grading; keep both records side by side for the rest of the term.
- **Ad-hoc `pg_dump`** is allowed **only immediately before a risky migration**,
  on the USC laptop only, with a stated **deletion deadline** at creation. Do
  not enable Supabase PITR. (Supabase Pro, if capacity forces it, includes
  non-optional ~7-day platform backups that age out days after the term
  purge — that is fine and out of our control.)

## 13. End of term — the ordered close-out (IRREVERSIBLE)

The purge is irreversible and there are no backups, so **run and verify exports
before purging**, in this order:

1. Final exports — every one of them takes the SAME `--out DIR` output root,
   so point them all at one new protected run directory and nothing has to be
   copied out of the repo afterwards:
   ```bash
   OUT=<protected folder>/2026-12-final
   uv run pull_responses.py --all              --out "$OUT"
   uv run export_grades.py   --all             --out "$OUT"
   uv run export_accounts.py                   --out "$OUT"
   uv run pull_responses.py --inclass-sessions --out "$OUT"
   ```
   (`--out` may point straight at the protected OneDrive folder; the layout
   under it is the usual `scripts/out/` one — `<slug>/`, `participation.csv`,
   `accounts.csv`, `inclass/`. Add `--dry-run` to any of them to print the
   resolved destination without touching the DB. `--inclass-sessions` refuses
   to overwrite an existing `sessions.csv`/`responses.csv` unless you add
   `--force`.) These two CSVs are **evidence, not grades**: session-time
   facts + stored responses, handle-keyed and pseudonymous. Roll call,
   excusals, partial-effort review, and the official participation number are
   computed in your private workbook (`Roll Call.xlsx` + the handle↔student
   record) outside this repo — see [ANALYTICS.md](ANALYTICS.md) §2.
2. **Verify they're readable on OneDrive** (copy them over and open them).
3. Join to people via your own handle↔student record → **grades into
   Brightspace**.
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
7. Shred the term's code pack CSV and your handle↔student delivery record.
8. The DB is now clean for next term's provisioning run.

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
  org invites are a `gh` CLI copy/paste block on the USC laptop (§9), never in
  Vercel.
- **Crons**: `web/vercel.json` declares the ONLY cron — `advance-sections`
  (every 5 min, weekdays, 15:00–23:59 UTC — see §2),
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

Section-specific syllabus links are static app assets, not calendar CSV data.
Place the PDF in `web/public/syllabi/`, then map the section id to its public
path in `web/src/content/site.ts`. An unmapped section simply has no syllabus
link on `/calendar`.

## 20. Quiz content: seed, hand off, export (parts model)

Quiz content is file-owned — ONE authoring file per module,
`data/ps-quiz-NN.json` (markdown prompt + parts carrying their answer keys
inline). Editing walkthrough: [EXTENDING.md](EXTENDING.md) §1.

- **Seed** (script): `uv run seed_questions.py --dry-run --module ps-quiz-NN`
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
  `uv run pull_responses.py --module ps-quiz-NN` (per-account Markdown grading
  copies, handle-keyed) and `uv run export_grades.py --module ps-quiz-NN`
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
uv run seed_questions.py --module ps-quiz-NN --replace-bank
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

- **Legacy-content cutover** (one-time, per module): today's `ps-quiz-NN.json`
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
  remaining legacy leftover `data/_module-template.json` and drop the
  `legacy_choice_explanations_snapshot` table.

## 21. Co-instructor content: their own quizzes and homework

A co-instructor publishes their OWN practice quizzes and homework to this app
without write access to this repo. Full design + where-everything-lives map:
[AUTHORING_HANDOFF.md](AUTHORING_HANDOFF.md). The operating essentials:

**The naming rule.** Every quiz bank is owned and prefixed. Yours are
`data/ps-quiz-NN.json` (slug `ps-quiz-NN`, `"instructor_id": "ps"`); a
co-instructor's are `ya-quiz-NN` in their own repo. So your own commands carry
the prefix now:

```bash
cd scripts
uv run seed_questions.py --module ps-quiz-01          # not "quiz-01"
uv run export_grades.py  --module ps-quiz-01          # writes out/ps-quiz-01/
```

**Your banks are the default tier.** A section serves its own instructor's
variant for a quiz number and falls back to yours when they have authored none
(`DEFAULT_CONTENT_OWNER` in `web/src/lib/core/instructors.ts`). So editing
`ps-quiz-05` reaches further than editing a variant — it also reaches every
co-instructor section that has no own quiz 5. The seeder prints this warning
before it writes.

**Onboarding a co-instructor** (once per person):

1. Read access to `dso576-apps` and `dso576-authoring-kit`. Never write.
2. `db/migrations/202619_authoring_role.sql` already created `author_ya`
   NOLOGIN with all grants/policies. Enable login:
   `alter role author_ya login password '<32 random alphanumerics>';`
3. Send them the connection string (host `aws-1-…`, port **5432**). They rotate
   the password on first use; afterwards nobody else holds it.
4. Set `OPENROUTER_API_KEY_YA` in Vercel so their sections bill their own LLM
   account. Unset is safe — the app falls back to the shared key.
5. Verify:
   `AUTHOR_DATABASE_URL='<their string>' uv run check_authoring_role.py --write-probe`

**Verifying what's live.** The admin Quizzes tab names the exact bank each
section is serving — `ya-quiz-01 (own)` vs `ps-quiz-01 (course default)`. That
label is the fastest check that a publish landed and that no section is
unintentionally on the fallback.

**After a Supabase restore, re-set their password.** Custom-role passwords are
not included in Supabase dumps or backups, so `author_ya` survives a restore but
silently cannot log in until you run the `alter role … password` again.

**Off-boarding.** `202619_authoring_role_down.sql` removes the ability to push
and leaves their content serving their sections untouched. To retire the content
too, use `seed_questions.py --replace-bank` — never a DELETE (it cascades to
`attempt_items` and destroys student history).
