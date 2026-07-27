# FERPA de-identification — full implementation plan (v3)

**Status: DRAFT v3 — v2 pivoted to PRE-ASSIGNED accounts (Peng,
2026-07-26) after review round 1. Awaiting round 2 (five axes, §12) and
Peng's sign-off. Nothing is implemented yet.**

*2026-07-26. Companion brief: [`FERPA_compliance-prompt.md`](FERPA_compliance-prompt.md).
Hard constraints: (a) FERPA — no identifiable student records outside
USC-approved systems; (b) teach students well. Everything else is design
choice, revisable — including plan tiers and pedagogy where they serve the
two constraints.*

---

## 0. Summary

The app currently stores identifiable student records on services with no
USC contract (Supabase, Vercel, GitHub, OpenRouter). **The fix: the app
becomes fully pseudonymous.** An account is a random pseudonym (handle) +
secret login code, **minted from the official roster on the USC laptop
before term** and delivered by USC-email mail-merge (or a printed card in
person). There is **no self-signup** and no in-app identity, ever. The
pseudonym↔person mapping lives only on USC OneDrive/laptop. Graded work
moves to Brightspace; per-student GitHub provisioning is deleted; the
GitHub DB-dump backup workflow is deleted. After migration, a complete
compromise of Supabase/Vercel/GitHub exposes nothing traceable to a person
beyond documented residuals (§1.3). No real student data exists today —
clean rebuild, not a data migration.

**v2→v3 pivot**: v2 used open internet signup + Brightspace handle-linking
+ a lock/purge step. Round 1 showed that linking/purge cluster is the
design's highest-risk machinery (typos, unlinked-student purges, an
irreversible bulk delete, heavy student-side messaging). Peng gets rosters
early, so pre-assignment deletes all of it: identity, section, and email
truth come from admin data; students only ever *receive* a code. Accepted
friction: code delivery (mail-merge + in-person stragglers) and
professor-mediated churn.

## 1. The compliance model

### 1.1 Data classification — what lives where

| Data | Where it lives |
|---|---|
| Who a student is (name, USC email, USC id, section membership truth) | Roster + Brightspace + USC OneDrive/laptop only. Never in the app. |
| Pseudonym ↔ identity mapping | Produced at mint time by the local mint script; ONE canonical file on USC OneDrive (name, email, section, handle — **no codes**). |
| Access codes | In the app (hashed? no — needed for login lookup; stored as-is server-side like today, RLS-denied) and transiently in the mail-merge file, which is **deleted after sending**; thereafter admin Reveal is the only copy outside students' own inboxes. |
| Profile info (preferred name, background, interests, goals) | Brightspace survey. In-app profile deleted. |
| Graded work (weekly artifact, project) | Brightspace submissions. |
| Practice work (quiz attempts, auto-grades, AI feedback, in-class responses, check-ins) | Supabase, keyed to the pseudonymous account; date granularity only (§2.5). |
| GitHub usernames | Brightspace survey → used from the USC laptop for org invites. Never in the app. |
| Weekly gleaned records (participation, grading pulls) | Exported weekly, pruned to what matters, stored on USC OneDrive — the only durable record. |
| DB backups | **None, by policy** (GitHub workflow deleted; no reliance on Supabase backups). Loss is absorbed by the participation-flexibility grading policy (§2.8). |

### 1.2 The breach test (the design invariant)

Full compromise of every third-party system yields: random handles,
self-explanatory-to-no-one section ids, practice answers, auto-grade
marks, AI feedback text, check-in statuses, calendar dates, and login
codes that unlock only pseudonymous accounts. No name, email, GitHub
username, or USC id. Enforced structurally (§7), not by convention.

### 1.3 Accepted residuals (explicit, on the record)

1. **Free-text self-identification** — students may type identifying info
   into open answers/check-ins. Their choice; shared input notice (§4.7)
   + syllabus statement. Such text can reach `eval_cache` and AI
   feedback; the term purge covers both (§5.5).
2. **Code sharing / impersonation** — bearer credential; syllabus makes
   the student responsible. 12-char codes prevent guessing; collusion is
   an academic-integrity matter.
3. **GitHub org membership** — joining the org shows the student's
   GitHub identity to other org members (member lists are org-internally
   visible) and to GitHub. Position (Peng, 2026-07-26): this is **normal
   cohort visibility** — these students take all their classes together
   and already know each other; classmates seeing classmates discloses
   nothing new. The genuinely new elements are mitigated: the *GitHub
   identity* link is under the student's control (a
   course-only/pseudonymous account is explicitly permitted, syllabus
   §6.5) and persistence is bounded (**student members removed at term
   end**, §8.8). Membership is not publicly visible by default.
4. **Relative-order timing channel** — serial row ids give within-day
   ordering (for in-class answers, within a known session window).
   Accepted: pseudonymous data; exploiting it needs classroom-level
   auxiliary knowledge.
5. **Small cells / one-off events** — a late-minted account, a section
   move, or a sparse activity-date pattern is re-identifiable with
   auxiliary knowledge. Accepted at ~70/section.
6. **Preview accounts** carry `preview_owner` naming the instructor —
   instructors aren't FERPA-protected students. Accepted.
7. **OpenRouter** receives answer text with no account identifier at all
   (verified: no user field/headers). Accepted.

## 2. Core design decisions

### 2.1 Two identifiers: HANDLE (public pseudonym) vs ACCESS CODE (secret credential)

- **Handle** — `S-` + 6 chars of the existing 30-symbol unambiguous
  alphabet (`S-K4M7X2`; mint-with-retry on the unique index). The
  account's public name: shown big on `/me`, everywhere in admin, and in
  every export; it is the join key to the OneDrive mapping. Knowing a
  handle grants nothing.
- **Access code** — 12 chars, same alphabet (30¹² ≈ 5×10¹⁷), displayed
  `XXXX-XXXX-XXXX`. **Login only.** Never in list payloads (existing
  invariant + test). Reveal stays per-account, guarded, admin-scoped.
- **UI language**: handle badged **PUBLIC**, code badged **SECRET —
  never share** (one consistent color/icon pair). Week-1 slide analogy:
  handle = username, code = password.
- **Normalization** (one shared spec for login, admin lookup, and the
  mint/lookup tooling): trim, case-fold, map confusables into the
  alphabet (O→0-class, I/L→1-class), strip dashes/spaces; handles
  tolerate a missing/doubled `S-` prefix. Code input: paste-tolerant,
  mobile `inputmode` hints.
- Why the split: admin surfaces and exports need a non-secret stable id;
  re-minting a compromised code changes nothing anywhere else (the
  mapping and all records key on the handle).

### 2.2 Account lifecycle — pre-assigned from the roster

1. **Pre-term mint**: roster arrives → `mint_accounts.py` (USC laptop,
   §5.3) creates one account per student — the **DB receives only
   handle + section + code**; the script's local outputs are (a) the
   canonical **mapping file** (name, email, section, handle — no codes)
   for OneDrive, (b) a **mail-merge file** (email, handle, code,
   instructions) — *deleted after the merge is sent*, (c) **printable
   per-section code cards** for in-person handout, (d) per-section
   **lookup sheets** (handle↔name, both sort orders) for the podium and
   office hours.
2. **Delivery**: Outlook mail-merge from USC email ("Your DSO-576 app
   access code — save it; sign in on laptop AND phone"). Students who
   can't yet access USC email get their **printed card in person** after
   an in-person identity check. A student not yet on the roster waits
   until enrollment lands (professor discretion: hand-mint early via the
   same tooling/admin Add).
3. **No self-signup**: there is no public account-creation route at all.
   Login (rate-limited, code-only) is the only unauthenticated write
   surface left.
4. **Roster churn (weekly or as-needed)**: re-run `mint_accounts.py
   --sync` with the latest roster export. It diffs against the mapping:
   new people → minted + appended to mapping + new merge file/cards;
   section changes → applied to the DB (mirroring official enrollment)
   and listed; people gone from the roster → **listed as drop
   candidates** (deletion is a separate confirmed flag or the admin
   Delete button — never automatic).
5. **Lost codes**: (a) still signed in on any device → `/me` → Reveal;
   (b) otherwise ask the professor (in person or from USC email) —
   mapping lookup by name → admin **Reveal** or **Re-mint**. Instructors
   can Reveal/Re-mint for their own sections. The account card + "sign in
   on two devices" copy make (a) the common case.
6. **Section moves**: admin/script only, mirroring official enrollment
   (self-service is unnecessary — the roster is truth).
7. **End of term**: ordered close-out (§8.8), full purge last.

### 2.3 GitHub: clone-only, required course infrastructure (no Brightspace content mirror)

- Delete the provisioning subsystem entirely: `cw_repos`, provision
  routes/scripts, `core/github.ts` (a clone-URL helper moves into
  `lib/hw/`), `GITHUB_PROVISION_TOKEN`/`GITHUB_TEMPLATE_REPO`/
  `GITHUB_REPO_OWNER`, roster GitHub columns/chips.
- Each week has a **course repo** (`hw_weeks.clone_repo`) students
  clone; `/hw` shows clone command + GitHub link + **Download-ZIP
  link** (codeload archive — works for public weeks and, once in the
  org, for private weeks in the browser).
- **A free GitHub account is required — and using git/GitHub is a course
  learning requirement** (Peng, 2026-07-26): working with repos is
  curriculum, not just a distribution channel, so GitHub-only
  distribution is pedagogically correct. A course-only/pseudonymous
  account is explicitly fine — the student controls what identity they
  expose. **Course content is NOT mirrored to Brightspace** (maintaining
  weekly zips is avoidable pain). Fallback for a stuck student (invite
  limbo, account trouble) is **ad hoc and temporary**: the instructor
  emails that week's zip from USC email on request — a bridge while the
  student gets GitHub working, never an alternate path through the
  course.
- **Public→private flip** (~week 3): ≥2 weeks' runway; Brightspace
  username survey opens ≥2 weeks ahead (due before the flip);
  `github_invites.py` (§5.4) validates usernames, invites, re-sends
  expired invites (they lapse in 7 days), emits a chase list. Flip on a
  week boundary; released public weeks stay public through their due
  date. `/hw` private-week note: "Repo 404? Accept your org invite
  (github.com/notifications) — still stuck? email your instructor."
- Optional taught step (weeks 1–2): fork the course repo and push to
  your own copy — keeps the git habit; not graded, not maintained.

### 2.4 The teaching surface: preserved, plus what pseudonymity requires

Unchanged: practice quiz (autosave, commit-to-reveal, auto-grade, AI
feedback, re-evaluate, download), live in-class flow (monitor, tally,
projector, reflections), homework checklists, calendar, `/me` history,
check-in nudges, struggling feed, dossier content, participation columns,
preview mode, admin scoping, quiz advance, strip guards, RLS. Names →
handles everywhere. Because accounts are pre-assigned, **every account is
a real enrolled student from day 0** — feeds and triage carry no junk.

Affordances that make the offline mapping workable:

- **At-risk export** (Accounts tab/Overview): one-click CSV — handle,
  section, chips/reasons, latest check-in status + date, participation
  ×2 — join it with the mapping for an Outlook mail-merge. **Weekly
  outreach** is a documented OPERATIONS procedure.
- **Lookup sheets** from `mint_accounts.py` (§2.2.1) — the podium /
  office-hours resolve-a-handle artifact. USC laptop/OneDrive only.
- **Find-by-handle quick-jump** on the Accounts tab → dossier.
  Office-hours move, documented: student opens `/me`, reads their handle
  to you.
- **Instructor note to student**: per-account free-text
  (`accounts.instructor_note`), set/cleared from the dossier, shown as a
  banner on `/me` — identity-free same-day encouragement.
- **Weekly glean** (documented): run the at-risk/participation exports,
  prune to what matters, store on OneDrive. This replaces any notion of
  long-term records in the app; the app is a working surface, OneDrive
  is the record.
- Every handle rendering is **click-to-copy**;
  `pull_responses.py --participation` survives, handle-keyed.

### 2.5 Timestamp policy: no time-of-day on account-linked rows

**Rule: a row linked (directly or transitively via FKs) to an account
stores at most a Pacific-timezone DATE.** Timestamps stay only on rows
describing instructor/system actions. Enforced structurally (§7).

| Table | Change |
|---|---|
| `accounts` (née `students`) | drop `created_at` |
| `access_codes` | drop `created_at` |
| `attempts` | drop `started_at` |
| `attempt_items` | drop `updated_at`/`ai_evaluated_at`; `committed_at` → `committed_on date`; `ai_evaluation` failure marker loses `at` (keeps `attempts` count; §4.6) |
| `icw_submissions` | drop `submitted_at`/`updated_at`/`created_at`; **add `submitted boolean not null default false`** (the finalize flag `submitted_at` secretly was); PK → `bigserial` (ordering) |
| `account_checkins` (née `student_checkins`) | `created_at` → `created_on date`; **PK → `bigserial`** (same-day ordering); indexes rebuilt on `(account_id, id desc)` |
| `eval_cache` | drop `created_at` |
| `icw_sessions` (`opened_at/closes_at/closed_at`), `cron_health`, `quiz_change_log`, content `updated_at`s | **kept** — non-student rows (live-window mechanic, ops audit) |

Code consequences: "newest first" = `order by id desc` only on the two
bigserial tables (uuids never ordered); in-class submitted-vs-draft
derives from the `submitted` boolean + session close via the existing
`effectiveSubmittedAt` rule (clock inputs are the kept `icw_sessions`
timestamps); AI-retry drops its stored-time check (§4.6); Pacific-date
helpers move to **`core/pacific.ts`** (layer rule: feature areas can't
import `quiz/schedule.ts`).

### 2.6 Naming: full rename to "account" (no split vocabulary)

`students` → **`accounts`**, `student_id` → `account_id`,
`student_checkins` → `account_checkins`, dossier →
`/admin/account/[id]`, Roster tab → **Accounts** tab, exports →
`export_accounts.py`. Rationale: a row is a pseudonymous account;
"student" would be the one identity-era word left. People remain
"students" in prose/syllabus; DB/code/UI say account/handle. (Renames
don't disturb FKs; no data to migrate; every reference is touched
anyway.)

### 2.7 Decision record: pre-assignment CHOSEN over open signup + linking

The v1/v2 design (open signup, Brightspace handle-linking, lock+purge)
was reviewed in round 1: its risk concentrated entirely in the linking
machinery — hand-typed handles, students submitting the secret code,
unlinked-student purges with no student-side feedback (a review
BLOCKER), an irreversible bulk delete needing four separate guards, and
a two-pass professor workflow. Pre-assignment (§2.2) deletes the entire
cluster because Peng receives rosters early and admin data is already
the truth for identity/section/email. Rejected variants: *hybrid*
(pre-assign + open signup for stragglers) — inherits both machineries;
*pure gate* ("no USC email yet, no participation") — subsumed: in-person
hand-provisioning covers those students with a printed card. Costs
accepted: no in-lecture self-signup moment (`/setup` becomes "sign in
with the code we sent you"); the professor mediates account events
(mint/churn/lost-code), bounded by tooling (§5.3).

### 2.8 Backups: NONE — retention minimization + a loss-tolerant grading policy

**`.github/workflows/db-backup.yml` is DELETED**, and **no Supabase
backup capability is relied on or enabled by us** (decision 18) — every
retained copy is retention to avoid, even pseudonymized. The only record
of consequence is the **weekly glean to OneDrive** (§2.4).

The safety net is **policy, not backups**: none of the app's data
matters for grades except participation, and the syllabus words
participation with explicit flexibility — *if data is ever lost, everyone
gets good participation for that week and we retry next week* (§6). This
loss-tolerance is itself a compliance feature: the app's records stay
low-stakes by construction. Practical notes: capacity may still force
Supabase Pro (OPERATIONS §14); Pro includes platform-internal daily
backups (~7-day rolling) that cannot be fully opted out of — that
retention lives inside the platform already holding the data, and after
the term-end purge it ages out within days; do not add PITR. Local
ad-hoc `pg_dump` remains allowed only immediately before a risky
migration (USC laptop, deleted after).

## 3. Schema migration — `db/migrations/202614_deidentify.sql` (+ `_down`)

One transaction; RLS on every table throughout; `check_rls.py` +
`check_deident.py` after applying; `db/schema.sql` rewritten.

1. **Wipe**: delete all rows from `attempts`, `attempt_items`,
   `icw_submissions`, `student_checkins`, `eval_cache`; delete all
   **non-preview** `students` rows (cascades clean `access_codes`). The
   two migration-seeded preview rows survive.
2. **Rename**: `students`→`accounts`, `student_checkins`→
   `account_checkins`, all `student_id`→`account_id`; dependent
   indexes/constraints renamed to match.
3. **`accounts`**: drop `name`, `email`, `github_username`,
   `created_at`, `on_roster`, `students_github_idx`. Add `handle text
   unique not null` — backfilled in-transaction for the two preview rows
   with reserved handles (`S-PVIEWP`/`S-PVIEWY`); add
   `instructor_note text`.
4. **`sections`**: drop `enrollment_open` — the two-phase concept is
   dead (no self-signup to gate). `seed_core.py`/`import_core.py` and
   `data/sections.json` handling updated accordingly.
5. **`access_codes`**: re-mint the two preview codes at 12 chars
   in-migration (no 8-char credential survives).
6. **Timestamp/PK changes** per §2.5 (incl. `icw_submissions.submitted`,
   two bigserial PKs, `(account_id, id desc)` index rebuilds).
7. **Drops**: `student_profiles`, `cw_repos`.
8. **`hw_weeks`**: rename `template_repo`→`clone_repo`; drop
   `repo_prefix`.
9. **`export_responses` view**: rebuilt — `handle` replaces
   `student_name`/`student_email`; `committed_on` replaces
   `committed_at`; still excludes preview accounts; column list asserted
   by `check_deident.py`.
10. **Down migration**: restores prior shapes (identity columns nullable);
    dev-safety only.

## 4. Web app changes (`web/`)

### 4.1 Auth (`lib/auth/`, `lib/core/identity.ts`, `app/api/auth/*`)

- **Public signup is deleted** (`POST /api/auth/signup` and
  `signupStudent` gone). Account creation exists only as
  `adminCreateAccount` (admin route, the Accounts-tab **Add account**)
  and the mint script's direct-DB path — both mint handle
  (`generateHandle()` + retry, beside `generateCode()`) + 12-char code.
- **Login**: `{code}` only, normalization per §2.1, rate-limited,
  uniform `bad_code` (a deleted/dropped account is indistinguishable
  from a typo — acceptable: drops know they dropped; copy says "code
  not working? see your professor").
- `GET /api/auth/me`: handle + section + quiz label + note presence.
  `GET /api/auth/my-code`: unchanged. No section-switch route (§2.2.6).

### 4.2 Sign-in UI + `/setup`

`SignInCard`: code-only field (§2.1 input behavior) + a **"No code / lost
your code?"** panel: (1) check your USC email for "DSO-576 access code";
(2) still signed in on another device → `/me` → Reveal; (3) otherwise see
your professor after class or email from your USC address — Re-mint takes
a minute. Same text in `/help` and the code email/card. `/setup` keeps
the laptop-setup pathway; its account step becomes **"Sign in with the
code from your USC email"** (no creation). The code email/card content is
specced: code, handle, section, sign-in URL, "sign in on laptop AND
phone", the lost-code rules.

### 4.3 `/me`, check-ins, notes

Keeps check-in nudge, week reminder, quiz + class history. Adds: account
card block (handle big + copyable; masked code + Reveal; PUBLIC/SECRET
badging) and the **instructor-note banner** when set. `/profile` +
`GET/PATCH /api/me/profile` deleted. Check-ins: `created_on` date,
id-ordering, shared free-text notice (§4.7).

### 4.4 `/hw`, `/help`, content files

`/hw`: clone command + GitHub link + Download-ZIP + instructions + due
items (due items may deep-link the Brightspace assignment); private-week
404 note. **Content rewrites enumerated**: `web/src/content/stages.ts`
(no email/GitHub signup, no provisioning; "sign in with your code"),
`help.ts` (**"How your account works"**: handle vs code, what's stored
where, what earns credit, lost code), `glossary.ts` (handle, access
code, artifact), `HomeworkView` copy (no "your repo will be named…").

### 4.5 Admin console

- **Accounts tab**: columns handle · section · check-in status ·
  participation ×2 · chips (Low participation / Struggling). Actions:
  **Add account** (late add — works regardless of any section state),
  Reveal, Re-mint, **Delete account** (drops; confirm + cascade),
  section move, **find-by-handle quick-jump**, **At-risk export**. Gone:
  names/emails/GitHub, roster CSV import, enrollment panel, provisioning
  UI.
- **Dossier** (`/admin/account/[id]`): titled by copyable handle;
  check-in history replaces the profile block; **instructor-note
  editor**; attempts + AI feedback + re-evaluate; in-class history incl.
  reflections; participation.
- **Live Class**: monitor/non-submitter lists show click-to-copy
  handles; submitted/draft renders from the `submitted` boolean.
  Projector unchanged.
- **Homework tab**: `clone_repo` + instructions + due items +
  copy-to-sections. **Preview mode**: `PreviewStudent.name` → handle
  (`PREVIEW_SELECT` + banners + tests updated — a real code change);
  preview accounts excluded from purge tooling via `preview_owner`.

### 4.6 Quiz area

Strip guards/reveal/parts registry unchanged. AI failure marker:
`{error:true, message, attempts, prompt_version}`; auto-retry while
`attempts < 3` via the existing conditional-UPDATE single-runner plus an
in-memory per-isolate cooldown (replaces the 20s stored-time check).
`committed_on` surfaces where `committed_at` did.

### 4.7 Cross-cutting

- Shared free-text notice: *"Don't put your name or personal details in
  answers. Your work is stored under your handle, not your name — your
  instructor can still connect your handle to you for grading."*
- Identity-sweep test: no `email`/`name`/`github` identifiers in
  `web/src` outside an allowlist (§7.5).
- Platform telemetry: no analytics SDKs (verified), verify no Vercel log
  drain at cutover, error-object-only logging, in-memory rate limiting,
  cookie carries only the code id, stale identity-era preview
  deployments deleted at cutover (§8.4).

## 5. Scripts (`scripts/`)

### 5.1 Deleted

`import_roster.py`, `provision_week.py`, `export_students.py`,
`scripts/roster.csv` (fixture), their tests, GitHub-token env handling,
**`.github/workflows/db-backup.yml`** (§2.8).

### 5.2 Reworked exports (handle-keyed, date-only)

`export_grades.py`, `pull_responses.py` (incl. `--participation`), new
`export_accounts.py` (handle, section, chips, participation — the weekly
glean + at-risk offline twin).

### 5.3 New `mint_accounts.py` (the account desk — replaces all linking machinery)

Runs on the USC laptop; reads the official roster export (column-mapping
flags like the old `import_roster.py`) and the local mapping file.
Dry-run by default; every action printed as a change plan first.

- **Initial mint / `--sync` diff against the mapping**: new people →
  mint (DB: account + code; mapping: append name/email/section/handle);
  section changes → apply to DB + list; people missing from roster →
  **drop-candidate list only** (deletion is `--apply-drops` with
  per-name confirmation, or the admin Delete button).
- **Outputs per run**: refreshed mapping file (→ OneDrive; never
  contains codes), mail-merge CSV for *new/re-minted* rows (email,
  handle, code, instructions — **delete after sending**), printable
  per-section code cards for the same rows, per-section lookup sheets
  (handle↔name, both sort orders).
- **Idempotency**: re-running with the same roster is a no-op; the
  mapping file is the join state. **The mapping file is critical local
  state** — kept on OneDrive (versioned); §11 covers the loss story.
- pytest fixtures: fresh mint, sync with adds/moves/drops, re-run
  idempotency, duplicate-email roster rows, mapping-file corruption
  refusal.

### 5.4 `github_invites.py`

Local-only; reads the Brightspace username survey CSV; validates
usernames exist before inviting; re-sends expired invites; reports
accepted/pending/invalid (the chase list). Never touches the DB.

### 5.5 `purge_term.py` (end of term)

Derives the account-linked table set by walking the FK graph from
`accounts` (same helper as `check_deident.py`), truncates them plus the
non-FK straggler `eval_cache`, preserves the two preview accounts (fresh
codes), prints what it did. Confirm-gated + `--dry-run`.

## 6. Brightspace, GitHub, syllabus

- **Brightspace items** (pre-term): profile/background survey; per-week
  artifact assignments (**Complete/Incomplete grade type; "one file,
  evidence visible on the first screen"** — format still varies per
  week); the GitHub-username survey (due before the flip). *(No
  handle-linking item — gone with the pivot. No content zips on
  Brightspace — content distribution is GitHub-only, §2.3.)*
- **Ops split**: each instructor checks their own sections' weekly
  artifacts (stated in OPERATIONS).
- **GitHub**: per-week course repos `NN-slug`; weeks 1–2 public; flip
  per §2.3; delete old per-student repos and ALL old backup artifacts at
  cutover; remove student org members at term end.
- **Syllabus** (`course_contents`) — written for **maximum FERPA
  compliance**, with the exact language grounded in researched guidance
  (round-2 FERPA review task: verify against DOE/USC FERPA guidance on
  de-identified records, third-party tools, and voluntary disclosure).
  Planned content:
  1. **Course-tools notice**: the practice app runs on non-USC services
     and therefore stores **no identifying information** — accounts are
     random pseudonyms; nothing there can be traced to a person. All
     identifiable coursework and grades live in Brightspace.
  2. **Access codes**: arrive by USC email; treat like a password; you
     are responsible for activity under your account; sharing it is an
     academic-integrity violation; "no code? see me after class."
  3. **Voluntary-disclosure note**: don't type your name or personal
     details into the app; anything you volunteer in free text is your
     choice, not required by the course.
  4. **Participation flexibility clause** (the §2.8 loss policy):
     participation is tracked pseudonymously as effort signals; if
     technical issues ever lose a week's data, that week is credited to
     everyone — no one's grade depends on the app's retention.
  5. **GitHub**: using git/GitHub is a course learning requirement — a
     free account is required; a course-only/pseudonymous account is
     explicitly fine; org membership is needed for private course
     material and the member list is visible to fellow course members
     (normal cohort visibility); all student members are removed at term
     end; all graded work is submitted on Brightspace regardless.
  6. **Data lifecycle**: the app's pseudonymous records are deleted at
     term end.

## 7. New invariants + structural enforcement

1. **No identity columns.** `check_deident.py`: walks the FK graph from
   `accounts` (auto-covers future tables), asserts no column named/like
   `name%`/`email%`/`github%`/`usc%` on that set (allowlist:
   `instructors.*`, `cron_health.name`).
2. **No time-of-day on account-linked rows.** Same FK-derived set: no
   `timestamptz/timestamp/time` columns; `export_responses` view column
   list equals an explicit allowlist.
3. **Serialization-level check**: route + script tests assert no ISO
   time-of-day pattern in account-linked API payloads or CSV/MD exports
   (catches timestamps hiding in jsonb — the `ai_evaluation.at` mode).
4. **Handles in payloads, codes never in lists**: extend
   `access-code-exposure.test.ts` (SANCTIONED set updated for renamed
   modules).
5. **The app never receives identity**: no route accepts identity fields
   (there is no signup route at all); `web/src` grep test bans
   `email`/`github_username`/identity-`name` outside an allowlist.
6. Existing invariants unchanged: strip tiers, scoping, RLS-everywhere,
   envelope, layers. CLAUDE.md + ARCHITECTURE §4 updated.

## 8. Cutover sequence

1. Wipe pre-authorized (Peng, 2026-07-26; all current data is debug).
2. Apply `202614_deidentify.sql` → `check_rls.py` + `check_deident.py`
   green → stamp marker; rewrite `db/schema.sql`.
3. Land web changes (§4) + scripts (§5) with full test gates; update
   `.env` templates (drop the three GitHub vars).
4. **External + local residue cleanup**: delete old per-student GitHub
   repos; delete `db-backup.yml` AND all existing backup artifacts;
   delete stale Vercel preview deployments; verify no Vercel log drain;
   delete local `backups/` + `scripts/out/*` on the dev box (real
   artifacts live on the USC laptop/OneDrive only).
5. **E2E verify** (preview deploy): mint a fixture roster via
   `mint_accounts.py` → log in with a minted code → practice quiz + AI
   feedback → live question round-trip (submitted flag) → check-in →
   admin monitor/dossier/note → Add-account + Reveal/Re-mint + Delete →
   `--sync` add/move/drop rehearsal → prod.
6. Docs (§9) + dated log entry.
7. **Pre-term ops**: real roster mint + mail-merge (delete merge file);
   cards printed; Brightspace items live; syllabus shipped (§6 language,
   FERPA-research-verified); GitHub-flip + invite-wave dates calendared;
   Supabase Pro only if capacity requires (OPERATIONS §14; no PITR,
   §2.8).
8. **End of term (ordered)**: exports (`export_grades`,
   `pull_responses --participation`, `export_accounts`) → join against
   the OneDrive mapping → grades entered in Brightspace → **then**
   `purge_term.py` → `check_deident.py` → remove student org members →
   done (no backup artifacts exist to age out).

## 9. Documentation updates (same change, not after)

OVERVIEW.md (URL map: drop `/profile`; routing table: accounts row,
mint_accounts row, provisioning row deleted), ARCHITECTURE.md (§2 auth
rewrite — no signup; §4 invariants), DATA_MODEL.md (accounts model,
handle/code, timestamp policy, pre-assignment lifecycle, no
`enrollment_open`), ANALYTICS.md (handle-keyed exports, participation
recipe), OPERATIONS.md (new runbook: pre-term mint + mail-merge +
in-person cards; roster-churn sync; lost codes — instructors Reveal for
own sections; weekly outreach; weekly glean to OneDrive; office-hours
flow — `/me` handle + lookup sheets + merged profile-survey prep sheet;
GitHub flip + invite waves; grading conventions; end-of-term ordered
checklist; backups section rewritten per §2.8), EXTENDING, CLAUDE.md
(invariants + dead-env list), plus the §4.4 content files. This plan +
brief stay in `development/shared/` as the decision record.

## 10. Testing & verification

- Route tests: login (normalization, uniform errors), admin account
  CRUD (Add works always, Delete cascades, Reveal/Re-mint scoping),
  payload guards (no identity fields, handles-not-codes, no
  time-of-day), submitted-flag class flow, dossier/note, at-risk
  export, section move.
- **Deletion inventory**: `roster.test.ts`,
  `roster.github-change.test.ts`, `roster.preview.test.ts`,
  `github.test.ts`, identity email/GitHub tests, `SignInCard.test.tsx`
  (rewritten), `me/profile.test.ts`, profile parts of
  `me/routes.test.ts`, `setup/provision/route.test.ts`,
  `RosterTab.test.ts`, roster route/participation tests,
  `scripts/test_import_roster.py`.
- Updated static guards: `layers.test.ts` (+ `core/pacific.ts`),
  `access-code-exposure.test.ts` SANCTIONED set, preview suites for
  handle-based preview.
- scripts pytest: §5.3 fixture matrix, exports, `check_deident.py`
  self-test, `purge_term.py` dry-run.
- Manual E2E per §8.5.

## 11. Risks & tradeoffs

| Risk | Position |
|---|---|
| **Mapping file lost/corrupted** | The one critical local state. OneDrive versioning + a copy refreshed every `--sync`. Worst case: rebuild by asking students to read their handle off `/me` (painful, possible). |
| Mail-merge misdelivery / wrong email | Emails come straight from the roster; on any report, Re-mint (old code dies instantly). |
| Student can't access USC email at start | In-person printed card after identity check. Accepted friction (Peng). |
| Late enrollees wait for a code | Bounded by `--sync` cadence + ad-hoc admin Add. Accepted. |
| Lost codes | Two-session redundancy, `/me` Reveal, professor Re-mint per section. |
| Code sharing / impersonation | Accepted residual; syllabus responsibility clause. |
| In-class "who hasn't submitted" shows handles | Lookup sheets + click-to-copy + find-by-handle. Accepted cost. |
| GitHub flip strands students | ≥2-week runway, invite validation/re-invites/chase list, week-boundary overlap; ad-hoc zip-by-email bridge for stuck students (GitHub use itself is required curriculum, §2.3). |
| Weekly artifact checking at 350 | Complete/Incomplete + first-screen rule + per-instructor split. |
| Practice-data loss (no backups at all) | Absorbed by policy: everyone gets good participation for the lost week, retry next week (syllabus clause §6.4); weekly OneDrive gleans bound the loss further. |
| Free-text self-identification | Accepted (notice + syllabus); purge covers eval_cache/feedback. |
| Serial-id ordering; small cells; org member visibility | Documented accepted residuals (§1.3). |

## 12. Review log

### Round 1 (2026-07-26) — five axes, all NOT SATISFIED; dispositions

Run against v1 (open signup + linking + purge). All findings were folded
into v2; the linking/purge findings then **motivated the v3 pivot**
(§2.7), which deletes that machinery outright. Still-applicable
dispositions carried into v3:

- **FERPA**: eval_cache purge gap → §5.5; structural FK-walk checker +
  view allowlist + serialization tests → §7; timing channel + small
  cells documented → §1.3; org member-list visibility + term-end removal
  → §1.3/§8.8; local/in-repo residue cleanup → §8.4; telemetry → §4.7.
  Backup-credential finding superseded by deleting GitHub dumps entirely
  (§2.8).
- **Logistics**: GitHub de-gating via Brightspace zips → §2.3; grading
  conventions + instructor split → §6; drop handling → §2.2.4; ordered
  end-of-term → §8.8; Brightspace re-view requirement — moot (no linking
  item). Lock/purge findings 1–5 — moot (machinery deleted by the
  pivot).
- **Pedagogy**: at-risk export + weekly outreach runbook, lookup sheets,
  find-by-handle + office-hours flow, instructor note, participation
  export, fork-and-push step → §2.4/§9. Link-related items moot.
- **Architecture**: full `accounts` rename → §2.6; migration
  wipe/backfill/preview spec → §3; preview name-read specced → §4.5;
  `submitted` boolean → §2.5; bigserial/ordering + index rebuilds →
  §2.5/§3; `core/pacific.ts` → §2.5; minting/normalization spec → §2.1;
  artifact/test/doc inventories → §5.1/§9/§10; `core/github.ts` fate →
  §2.3. Section-switch route — moot (no self-service switching).
- **Ease-of-use**: purge-feedback BLOCKER — **eliminated by the pivot**
  (no purge); save-gate — superseded (codes arrive by email/card, not a
  one-time screen; the email/card content is specced §4.2); lost-code
  panel → §4.2; anonymity copy → §4.7; GitHub flip runway → §2.3;
  content-file enumeration → §4.4; input normalization → §2.1; ZIP +
  deep links → §4.4; two-device copy → §2.2/§4.2.

### Round 2 — pending, against v3. Reviewers are told: only FERPA + good
teaching are hard constraints (plan tiers and pedagogy adjustments are in
scope where they serve those); validate the pre-assignment pivot itself,
verify round-1 dispositions, and raise anything new.

## 13. Scope notes

In scope wherever it serves the two hard constraints: paid plan tiers
(only if capacity requires; never for backups — §2.8), pedagogy
adjustments that simplify compliance (the participation-flexibility
clause is the exemplar). Still out: Brightspace API integration (all
Brightspace steps stay manual/CSV) and USC SSO (the design needs no
identity at all).
