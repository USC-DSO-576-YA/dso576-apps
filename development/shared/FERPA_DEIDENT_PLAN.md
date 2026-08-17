# FERPA de-identification — full implementation plan (v4, final)

> **IMPLEMENTED 2026-07-27** (cutover log:
> `development/log/2026-07-27-ferpa-deident-cutover.md`), then AMENDED
> 2026-08-17 (`development/log/2026-08-17-provision-card-packs.md` and
> `…-handle-visible-and-identity-purge.md`). **Two deliberate deviations from
> the plan below:**
>
> 1. **No roster, no mapping, no identity tooling in this repo.** Accounts are
>    provisioned as ANONYMOUS handle+code pairs by `scripts/provision_codes.py`;
>    the instructor pairs them to students outside the repo. `mint_accounts.py`
>    (§5.3), `github_invites.py` (§5.4) and `import_roster.py` were DELETED —
>    do not follow any procedure below that invokes them, including
>    `--sync` (§204) and `--rebuild` (§396).
> 2. **The HANDLE is shown to the student** (top-bar menu, `/me`, setup pill) —
>    §2.1's "instructor-side only" no longer holds. The ACCESS CODE is still
>    never rendered on any student surface.
>
> **`docs/` is current truth; this file is the reasoning that got us there.**

**Original status line (historical): REVIEW COMPLETE — all five review axes
SATISFIED (round 4 of 10 authorized; full log §12). Awaiting Peng's sign-off.**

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
before term** and delivered by USC-email mail-merge (or printed card in
person). There is **no self-signup** and no in-app identity, ever. The
pseudonym↔person mapping lives only on USC OneDrive/laptop. Graded work
moves to Brightspace; per-student GitHub provisioning is deleted; the
GitHub DB-dump backup workflow is deleted (no backups by policy). After
migration, a complete compromise of Supabase/Vercel/GitHub exposes nothing
traceable to a person beyond documented residuals (§1.3). No real student
data exists today — clean rebuild, not a data migration.

**v2→v3 pivot (recorded §2.7):** open signup + Brightspace handle-linking
+ lock/purge was replaced by pre-assignment after round 1 showed the
linking machinery was the design's highest-risk cluster. Round 2 validated
the pivot on all five axes.

## 1. The compliance model

### 1.1 Data classification — what lives where

| Data | Where it lives |
|---|---|
| Who a student is (name, USC email, USC id, section membership truth) | Roster + Brightspace + USC OneDrive/laptop only. Never in the app. |
| Pseudonym ↔ identity mapping | Produced at mint time; ONE canonical file on USC OneDrive (name, email, section, handle, status — **no codes**). |
| Access codes | In the app, plaintext server-side (RLS-denied): **plaintext is required by the admin Reveal feature**, not by login (login could hash) — accepted because codes unlock only pseudonymous data. Transient copies: the mail-merge file (deleted after send verification) and USC Outlook Sent Items (USC system — fine, documented). |
| Profile info (preferred name, background, interests, goals) | Pre-Course Survey, a **USC Qualtrics** form (was Brightspace; channel changed 2026-08-14 — Qualtrics is equally a USC system, so the analysis below is unchanged). In-app profile deleted. |
| Graded work (weekly artifact, project) | Brightspace submissions. |
| Practice work (quiz attempts, auto-grades, AI feedback, in-class responses, check-ins) | Supabase, keyed to the pseudonymous account; date granularity only (§2.5). |
| GitHub usernames | Pre-Course Survey (USC Qualtrics) → org invites run from the USC laptop. Never in the app. |
| Weekly gleaned records (participation, grading pulls) | Exported weekly, pruned, stored on USC OneDrive — the only durable record. |
| DB backups | **None, by policy** (GitHub workflow deleted; no reliance on Supabase backups). Loss absorbed by the participation-flexibility policy (§2.8). |

### 1.2 The breach test + the recorded §99.31(b)(1) determination

Full compromise of every third-party system yields: random handles,
section ids, practice answers, auto-grade marks, AI feedback text,
check-in statuses, calendar dates, and login codes that unlock only
pseudonymous accounts. No name, email, GitHub username, or USC id.
Enforced structurally (§7).

**Reasonable determination (Peng, 2026-07-26, per 34 CFR 99.31(b)(1))**:
the records held outside USC are determined not to be personally
identifiable — a reasonable person in the school community without
personal knowledge of the relevant circumstances could not identify a
student with reasonable certainty from them, taking into account other
reasonably available information: the handle↔person mapping is held only
in USC systems and is not reasonably available to outside parties;
quasi-identifier risks (section + date patterns, ordering, one-off
events) were analyzed and accepted in §1.3; free-text self-disclosure is
mitigated by notice + remediation-on-discovery (§1.3.1). Basis is
99.31(b)(1) de-identification — deliberately NOT the 99.31(b)(2)
record-code provision, which is limited to education research.
Operational corollary (OPERATIONS): never fulfill a targeted request like
"show me S-XXXXXX's work" for a party who plausibly knows whose handle it
is. (Supporting guidance: PTAC *Data De-identification: An Overview of
Basic Terms*; PTAC *Protecting Student Privacy While Using Online
Educational Services* (2014) — a service that receives/maintains no PII
from education records does not trigger FERPA; USC faculty FERPA guidance
explicitly permits unique student codes and warns against PII in
generative-AI tools — our OpenRouter payload carries no identifier.)

### 1.3 Accepted residuals (explicit, on the record)

1. **Free-text self-identification** — students may type identifying
   info (their own or a classmate's) into open answers/check-ins. Their
   choice; shared input notice (§4.7), syllabus statement, and
   **remediation on discovery**: per-row redact affordances (§4.5) + the
   OPERATIONS "PII scrub" entry + the syllabus invitation to report
   accidental disclosure for deletion. Such text can reach `eval_cache`
   and AI feedback; redaction and the term purge cover both.
2. **Code sharing / impersonation** — bearer credential; syllabus makes
   the student responsible. 12-char codes prevent guessing.
3. **GitHub org membership** — member lists are visible to fellow org
   members. Position (Peng): **normal cohort visibility** — these
   students take all classes together and already know each other. The
   new elements are mitigated: GitHub identity is under the student's
   control (course-only/pseudonymous account explicitly permitted,
   §6.6) and persistence is bounded (members removed at term end,
   §8.8). Not publicly visible by default.
4. **Relative-order timing channel** — serial ids give within-day (and
   within-session) ordering. Accepted: pseudonymous; exploiting it needs
   classroom-level auxiliary knowledge.
5. **Small cells / one-off events** — late mints, section moves, sparse
   date patterns (`created_on`/`first_login_on` are dates on accounts)
   are re-identifiable with auxiliary knowledge. Accepted at ~70/section.
6. **Preview accounts** carry `preview_owner` naming the instructor —
   not a student. Accepted.
7. **OpenRouter** receives answer text with no identifier of any kind.
   Accepted (and disclosed, §6.4).
8. **Physical artifacts** — printed code cards and podium lookup sheets
   are full-class mapping/credential artifacts: handled like a gradebook
   (locked bag, minimal copies, leftover cards shredded after week 2,
   sheets shredded at term end; rules in OPERATIONS).

## 2. Core design decisions

### 2.1 Two identifiers: HANDLE (public pseudonym) vs ACCESS CODE (secret credential)

- **Handle** — `S-` + 6 chars of the existing 30-symbol unambiguous
  alphabet (`23456789ABCDEFGHJKMNPQRSTVWXYZ`), e.g. `S-K4M7X2`;
  mint-with-retry on the unique index. The account's public name: shown
  big on `/me` (with a purpose sentence: "your name in this app — read
  it to your instructor at office hours; safe to share"), everywhere in
  admin, and in every export; the join key to the OneDrive mapping.
- **Access code** — 12 chars, same alphabet (30¹² ≈ 5×10¹⁷), displayed
  `XXXX-XXXX-XXXX`. **Login only.** Never in list payloads. Reveal
  per-account, guarded, instructor-scoped.
- **Badging**: handle = PUBLIC, code = SECRET — one consistent
  color/icon pair; week-1 slide analogy: handle = username, code =
  password.
- **Normalization (one shared spec)**: uppercase, strip spaces/dashes,
  tolerate missing/doubled `S-` prefix; then **REJECT any character
  outside the alphabet** with copy "codes never contain 0, O, 1, I, L
  or U — check for a misread." (No confusable *mapping* — the excluded
  characters cannot appear in stored values, so mapping onto them was
  self-contradictory; rejection with guidance is correct.) Code input:
  paste-tolerant, mobile `inputmode` hints. Client-side shape detection:
  an entry matching the handle shape gets "That's your **handle** (your
  public name). Sign in with the 12-character SECRET code from the same
  email."
- **Cross-language single source of truth**: alphabet, lengths, prefix,
  and normalization test vectors live in ONE shared fixture file
  (pattern: `web/src/lib/quiz/fixtures/answered-fixtures.json` shared by
  `parts.ts` ↔ `answered.py`), consumed by both `identity.test.ts` and
  the `mint_accounts.py` pytest — TS and Python implementations cannot
  drift silently. The Python minter retries on unique violation exactly
  like the web side (the DB unique indexes are the shared backstop).

### 2.2 Account lifecycle — pre-assigned from the roster

1. **Pre-term mint** (calendared ~1 week out, §8.7): roster →
   `mint_accounts.py` (USC laptop, §5.3). DB receives only handle +
   section + code (+ `created_on` date). Local outputs: canonical
   **mapping file** (name, email, section, handle, status — no codes)
   → OneDrive; **mail-merge CSV** (email, handle, code, instructions) —
   created in a designated local folder, **deleted only after the
   Outlook Sent count is verified** against the row count; **printed
   code cards**; per-section **lookup sheets** (handle↔name, both sort
   orders) — shared per-instructor via USC OneDrive so the
   co-instructor can run her own account desk.
2. **Card spec + custody**: outside = student name + section (matching
   at handout; the card is a USC-laptop print artifact, allowed to
   carry identity); inside = handle, code, sign-in URL, the lost-code
   rules, "sign in on laptop AND phone now." Custody per §1.3.8. Cards
   are printed **only for not-yet-activated accounts** (see
   `first_login_on`), not the whole class.
3. **Delivery + day-1 choreography** (OPERATIONS): merge lands ≥3 days
   pre-term, subject line **"DSO-576 access code"** (a constant string,
   reused verbatim in the sign-in panel, `/help`, and the week-1
   slide — "search your USC inbox for DSO-576"; include check
   junk/quarantine); day-before reminder: "bring your code — you'll use
   it in lecture 1." The email/card body carries TWO links: "Sign in:
   <URL>" and "Set up your laptop before week 1: <URL>/setup." Each
   section's instructor brings that section's unclaimed card pack to
   lecture 1; claim point before class/at the break with ID check.
   **Session 1's live question is an ungraded warm-up; participation
   counting starts at session 2** — mechanically: the question-open
   dialog gains a **"warm-up (doesn't count)" toggle** setting
   `icw_sessions.is_warmup` (an instructor-action row —
   timestamp-policy-clean), **excluded from participation math
   entirely — both the held count and the submission count** (in
   `participation.ts`, the roster/at-risk export composition,
   `pull_responses.py --participation`, and the ANALYTICS.md formula;
   unit test: a warm-up submission changes neither side); also useful
   for future demo questions. The OPERATIONS
   day-1 checklist says explicitly: "open session 1's question with the
   warm-up toggle ON" (forgetting it would hand the codeless ~10% a
   participation miss that chip suppression doesn't cover). (ANALYTICS
   records the accepted rounding: a section-moved student's denominator
   includes the new section's pre-move sessions — rare, and mostly
   inside the chip-suppressed first two weeks.) Re-mint deliveries use
   a distinct subject
   ("Your NEW DSO-576 access code — the old one no longer works");
   the lost-code panel says "use the newest email if you have more than
   one."
4. **Activation tracking**: `accounts.first_login_on date` (Pacific,
   date-only — policy-compliant) set on first successful login. Accounts
   tab gets a **"Never signed in" chip/filter** + at-risk-export column;
   week-1 runbook step: after lecture 2, export never-signed-in handles
   → mapping join → chase by email/in person. This is the delivery
   failure detector (bounced/junked/unread merge emails are otherwise
   silent).
5. **No self-signup**: no public account-creation route exists. Login
   (rate-limited, code-only) is the only unauthenticated write surface.
6. **Roster churn** (weekly or as-needed; a planned day-0/day-1 run is
   part of the calendar): `mint_accounts.py --sync` per §5.3 — with
   three-way reconciliation (roster ↔ mapping ↔ DB) at the start of
   every run. New people minted; section changes applied + listed;
   people missing from the roster → **drop candidates only**.
   **No drop deletions until after the USC add/drop deadline** (an
   extra pseudonymous account is harmless; churn-window deletions
   destroy history for re-adds). Mapping rows are never removed —
   status flips to `dropped <date>`; a re-appearing dropped person is
   **reactivated under the same handle**, not re-minted.
7. **Admin Add account** (web UI) is **emergency-only** (in-person
   hand-mint): its UI copy instructs recording the student in the
   mapping immediately; the next `--sync` reconciliation verifies (an
   unmapped DB account is a hard-stop repair item, not a silent orphan).
8. **Drops**: after the add/drop deadline, confirmed drops are deleted
   (admin Delete or `--apply-drops`); mapping row flips to `dropped`.
9. **Lost codes**: (a) signed in anywhere → `/me` → Reveal; (b)
   otherwise ask instructor (in person / from USC email) — lookup sheet
   → admin Reveal/Re-mint (instructors handle their own sections).
10. **Section moves**: admin/script only, mirroring official enrollment.
11. **End of term**: ordered close-out (§8.8), full purge last.

### 2.3 GitHub: clone-only, required curriculum (no Brightspace content mirror)

- Delete the provisioning subsystem entirely: `cw_repos`, provision
  routes/scripts, `core/github.ts` (a clone-URL helper moves into
  `lib/hw/`), `GITHUB_PROVISION_TOKEN`/`GITHUB_TEMPLATE_REPO`/
  `GITHUB_REPO_OWNER`, roster GitHub columns/chips.
- Each week has a **course repo** (`hw_weeks.clone_repo`) students
  clone; `/hw` shows clone command + GitHub link + Download-ZIP link.
- **Using git/GitHub is a course learning requirement** (Peng,
  2026-07-26): working with repos is curriculum, not just distribution —
  GitHub-only distribution is pedagogically correct. A free
  course-only/pseudonymous account is explicitly fine. **No Brightspace
  content mirror**; the fallback for a stuck student is **ad hoc and
  temporary** (instructor emails that week's zip from USC email — a
  bridge, not an alternate path).
- **The forcing function (converged pedagogy + logistics + ease-of-use
  finding): GitHub readiness is driven through the existing graded
  rhythm, before the flip** — (a) weeks 1–2 **due items** include
  "create your GitHub account" and "submit the Pre-Course Survey" (which
  carries the GitHub username)
  (authored text, zero code); (b) **the week-2 graded Brightspace
  artifact IS GitHub-readiness evidence** — e.g., a screenshot of the
  student's fork or `git remote -v` output ("evidence on the first
  screen", Complete/Incomplete) — simultaneously assessing the git
  learning objective (which otherwise had no assessment) and verifying
  **account + git use** ≥1 week before the flip (survey submission and
  invite acceptance are covered by layers (d) and the invite-script
  chase — three layers jointly, not the artifact alone). The week-2
  instructions link the taught fork step as "how to produce this
  evidence," so the artifact is a ramp for ZIP-only students, not a
  wall;
  (c) weeks 2–3 `/hw` instructions carry the pre-flip note ("From
  <date> repos are private — by then: GitHub account → survey → accept
  the invite at github.com/notifications"); (d) OPERATIONS names the
  **survey non-submitter chase** — `github_invites.py`'s chase list only
  sees students who submitted a username; the never-submitted cohort must
  be chased deliberately, not discovered at the 404. **Channel change
  2026-08-14:** the survey moved from Brightspace to USC Qualtrics, and
  this is the one operational detail that actually changes. Brightspace
  had a non-completion view (who owes one); Qualtrics reports *responses*
  only, so the cohort is now derived by **subtracting the response roster
  from the enrolled roster** — which requires the form to ask for USC
  email/ID as a required question. See OPERATIONS §9.
- **Public→private flip** (~week 3): ≥2 weeks' runway; the Pre-Course Survey
  due before the flip; `github_invites.py` validates usernames, invites,
  re-sends expired invites (they lapse in 7 days), emits a chase list,
  and accepts a single ad-hoc username (late adds: collect the username
  at code hand-off, invite same-day — OPERATIONS late-add entry). Flip
  on a week boundary; released public weeks stay public through their
  due date. `/hw` private-week note: "Repo or ZIP not loading? You must
  be signed in to GitHub and have accepted your org invite
  (github.com/notifications) — still stuck? email your instructor."
- **The valve is bounded** (OPERATIONS): per week per section, the
  instructor sends at most ONE bridge email (chase list as BCC, zip
  attached — one action, not N); any student's bridge ends after one
  week ("in the org by next week"); each bridge use is logged as an
  at-risk signal in the weekly triage. Repeated bridge use = outreach
  candidate, not a permanent alternate path.
- Taught step (weeks 1–2): fork the course repo and push to your own
  copy — the git habit that week 2's artifact then evidences. "Create a
  (course-only is fine) GitHub account" stays an explicit `/setup`
  stage (§4.4) — required curriculum doesn't vanish with the signup
  machinery.

### 2.4 The teaching surface: preserved, plus what pseudonymity requires

Unchanged: practice quiz (autosave, commit-to-reveal, auto-grade, AI
feedback, re-evaluate, download), live in-class flow (monitor, tally,
projector, reflections), homework checklists, calendar, `/me` history,
check-in nudges, struggling feed, dossier content, participation columns,
preview mode, admin scoping, quiz advance, strip guards, RLS. Names →
handles everywhere. Pre-assignment means every account is a real enrolled
student from day 0.

Affordances:

- **At-risk export**: one-click CSV — handle, section, chips/reasons
  (incl. **Never signed in**), latest check-in status + date,
  participation ×2, **note-set flag** (so weekly outreach doesn't
  double-nudge). Join with the mapping for Outlook mail-merge.
- **At-risk FILTER stays in the UI** (union of concerning signals,
  most-signals-first — the old Roster behavior), not just chips: triage
  happens at a glance pre-class and mid-office-hours, not in CSVs.
- **Lookup sheets** (§2.2.1) — shared per-instructor via OneDrive.
- **Find-by-handle quick-jump** on the Accounts tab → dossier.
  Office-hours move: student opens `/me`, reads their handle.
- **Instructor note to student** (`accounts.instructor_note`, dossier
  editor, `/me` banner): editor carries the admin-side hint **"handles
  only — no names; this text is stored outside USC systems."**
  `/api/auth/me` returns the note **text** (it's the student's own
  account; presence-only can't render a banner). At term purge only the
  two preview rows survive (§5.5), with notes NULLed.
- **Late-enrollee fairness**: BOTH participation denominators are
  filtered by `accounts.created_on` — in-class counts only sessions
  held on/after it (filter on the kept `icw_sessions.opened_at`), and
  the quiz column counts only quizzes released on/after it; the
  Low-participation chip is suppressed for accounts younger than ~2
  weeks — a week-3 add must not carry false "behind" signals all term.
- **Weekly triage** (OPERATIONS): at-risk export + mapping join + **the
  per-section Brightspace Complete/Incomplete artifact view** (homework
  non-submission is no longer visible in-app; the runbook names it so
  the habit survives).
- **PII scrub affordances** (FERPA remediation): **redact =
  content-clear, never row-delete** — blank the check-in `message` /
  the `icw_submissions.responses` jsonb / the open-part answer while
  keeping the row and its `submitted`/committed flags, so **redaction
  never costs participation credit**. Clear-answer computes
  `openAnswersHash` from the stored answers BEFORE clearing (to delete
  the `eval_cache` row — safe even if shared by an identical answer:
  it's a cache, re-eval refills) and removes the AI feedback.
  OPERATIONS "PII scrub" entry; syllabus invites students to report
  accidental disclosure.
- Every handle rendering is click-to-copy;
  `pull_responses.py --participation` survives, handle-keyed.
- **"Not an archive" honesty**: `/me` history + quiz pages carry one
  line — "Your work here isn't backed up and is deleted after the term —
  use Download to keep copies"; a final-week banner nudges downloads
  before the purge date.

### 2.5 Timestamp policy: no time-of-day on account-linked rows

**Rule: a row linked (directly or transitively via FKs) to an account
stores at most a Pacific-timezone DATE.** Timestamps stay only on rows
describing instructor/system actions. Enforced structurally (§7).

| Table | Change |
|---|---|
| `accounts` (née students) | drop `created_at`; **add `created_on date`, `first_login_on date`** (Pacific; §2.2.4, §2.4 late-enrollee fairness) |
| `access_codes` | drop `created_at` |
| `attempts` | drop `started_at` |
| `attempt_items` | drop `updated_at`/`ai_evaluated_at`; `committed_at` → `committed_on date`; `ai_evaluation` failure marker loses `at` (keeps `attempts`; §4.6) |
| `icw_submissions` | drop `submitted_at`/`updated_at`/`created_at`; **add `submitted boolean not null default false`**; PK → bigserial |
| `account_checkins` (née student_checkins) | `created_at` → `created_on date`; PK → bigserial; indexes rebuilt on `(account_id, id desc)` |
| `eval_cache` | drop `created_at` |
| `icw_sessions` (`opened_at/closes_at/closed_at`), `cron_health`, `quiz_change_log`, content `updated_at`s | **kept** — non-student rows |

Code consequences: ordering by id only on the two bigserial tables;
submitted-vs-draft derives from the boolean + session close via the
existing `effectiveSubmittedAt` rule (clock inputs = kept `icw_sessions`
timestamps); AI-retry drops its stored-time check; Pacific-date helpers
move to **`core/pacific.ts`**.

### 2.6 Naming: full rename to "account"

`students` → **`accounts`**, `student_id` → `account_id`,
`student_checkins` → `account_checkins`, dossier → `/admin/account/[id]`,
Roster tab → **Accounts**, exports → `export_accounts.py`. A row is a
pseudonymous account; "student" would be the one identity-era word left.
People remain "students" in prose/syllabus.

### 2.7 Decision record: pre-assignment CHOSEN over open signup + linking

v1/v2's open signup + Brightspace linking + lock/purge concentrated risk
in hand-typed identifiers, an irreversible bulk purge (a round-1
BLOCKER for its silent student-side failure), and a two-pass professor
workflow. Peng receives rosters early; admin data is already the truth
for identity/section/email, so pre-assignment deletes the whole cluster.
Rejected: hybrid (inherits both machineries); hard gating on USC-email
access (subsumed by in-person hand-provisioning). Costs accepted: no
in-lecture self-signup moment; the professor mediates account events,
bounded by tooling (§5.3) and the co-instructor's shared lookup sheets.

### 2.8 Backups: NONE — retention minimization + loss-tolerant grading

`db-backup.yml` is DELETED; no Supabase backup capability is relied on
or enabled by us (decision 18). The only durable record is the weekly
OneDrive glean (§2.4). The safety net is **policy**: participation
grading carries an explicit flexibility clause — a lost week is credited
to everyone (§6.5) — keeping the app's records low-stakes by
construction. **Catastrophic-loss recovery is specced anyway** because
total DB loss would brick login, not just lose records:
`mint_accounts.py --rebuild` recreates all accounts from the mapping
with the **same handles** and fresh codes → one mail-merge → ~a day's
outage + one credited week, participation continuity preserved via
gleans. Notes: Supabase Pro (if capacity forces it, OPERATIONS §14)
includes non-optional ~7-day platform backups — same platform, ages out
days after the term purge; do not add PITR. Ad-hoc local `pg_dump` is
allowed only immediately before a risky migration, with a **deletion
deadline** stated at creation (USC laptop only).

## 3. Schema migration — `db/migrations/202614_deidentify.sql` (+ `_down`)

One transaction; RLS maintained; `check_rls.py` + `check_deident.py`
after; `db/schema.sql` rewritten.

1. **Wipe**: delete all rows from `attempts`, `attempt_items`,
   `icw_submissions`, `student_checkins`, `eval_cache`; delete all
   non-preview `students` rows (cascades clean `access_codes`).
2. **Rename**: `students`→`accounts`, `student_checkins`→
   `account_checkins`, `student_id`→`account_id`; dependent
   indexes/constraints renamed.
3. **`accounts`**: drop `name`, `email`, `github_username`,
   `created_at`, `on_roster`, `students_github_idx`. Add `handle text
   unique not null` — preview rows backfilled in-transaction with
   reserved handles **`S-PREVWP` / `S-PREVWY`** (alphabet-valid chars
   only); add `instructor_note text`, `created_on date`,
   `first_login_on date` (nullable; preview rows get `created_on` =
   migration date).
4. **`sections`**: drop `enrollment_open` (no signup to gate; §4.8
   inventories every consumer).
5. **`access_codes`**: re-mint the two preview codes at 12 chars.
6. **Timestamp/PK changes** per §2.5 (incl. `submitted` boolean, two
   bigserial PKs, index rebuilds); `icw_sessions` gains
   `is_warmup boolean not null default false` (§2.2.3; down-migration
   drops it).
7. **Drops**: `student_profiles`, `cw_repos`.
8. **`hw_weeks`**: rename `template_repo`→`clone_repo`; drop
   `repo_prefix`.
9. **`export_responses` view**: rebuilt — `handle`, `committed_on`;
   preview-excluded; column list asserted by `check_deident.py`.
10. **Down migration**: prior shapes, identity columns nullable;
    dev-safety only.

## 4. Web app changes (`web/`)

### 4.1 Auth

- **No public signup.** `adminCreateAccount` (Accounts-tab Add —
  emergency-only per §2.2.7) and `mint_accounts.py` are the only
  creation paths; both mint via the shared-fixture rules (§2.1).
- **Login**: `{code}` only; §2.1 normalization/rejection; uniform
  `bad_code`; sets `first_login_on` (once). Rate-limited.
- `GET /api/auth/me`: handle + section + quiz label + **instructor-note
  text**. `GET /api/auth/my-code`: unchanged. No section-switch route.

### 4.2 Sign-in UI + `/setup`

`SignInCard`: code-only field (paste-tolerant, `inputmode`, dash
stripping, non-alphabet rejection copy, handle-shape detection message)
+ **"No code / lost your code?"** panel: (1) search USC mail for
"DSO-576 access code" (check junk/quarantine; if several, use the
newest); (2) still signed in on another device → `/me` → Reveal; (3)
otherwise see your instructor after class or email from your USC
address — a new code takes a minute. Same text in `/help` and the code
email/card. `/setup` keeps the laptop pathway; its account step is
"Sign in with the code from your USC email."

### 4.3 `/me`, check-ins, notes

Account card block (handle big + copyable + purpose sentence; masked
code + Reveal; PUBLIC/SECRET badging), instructor-note banner,
"not-an-archive" line + final-week download nudge (§2.4). `/profile` +
profile routes deleted. Check-ins: `created_on`, id-ordering, shared
free-text notice.

### 4.4 `/hw`, `/help`, content files

`/hw`: clone + GitHub link + Download-ZIP + instructions + due items
(optional Brightspace deep links); private-week 404 note. Content
rewrites enumerated: `stages.ts`, `help.ts` (**"How your account
works"**), `glossary.ts`, `HomeworkView` copy.

### 4.5 Admin console

- **Accounts tab**: columns handle · section · check-in · participation
  ×2 · chips (**Never signed in** / Low participation / Struggling) +
  the **At-risk union filter** (most-signals-first). Actions: Add
  (emergency mint, with "record in mapping" copy), Reveal, Re-mint,
  **Delete** (drops; confirm + cascade; **refuses preview accounts** —
  `preview_owner IS NOT NULL` → error + route test), section move,
  find-by-handle, at-risk export (columns per §2.4).
- **Dossier** (`/admin/account/[id]`): copyable handle title; check-in
  history (with **per-row redact/delete**); instructor-note editor (+
  no-names hint); attempts + AI feedback + re-evaluate + **clear-answer
  redaction** for open parts; in-class history incl. reflections (with
  per-row redact); participation.
- **Live Class**: handles click-to-copy; submitted/draft from the
  boolean. Projector unchanged.
- **Homework tab**: `clone_repo` + instructions + due items +
  copy-to-sections. **Preview mode**: `PreviewStudent.name` → handle
  (`PREVIEW_SELECT`, banners, tests).
- **Overview tab**: enrollment pills / "N enrolling" stat **removed**
  (`enrollment_open` is gone); ops-health card unchanged.

### 4.6 Quiz area

Strip guards/reveal/parts unchanged. AI failure marker `{error:true,
message, attempts, prompt_version}`; auto-retry while `attempts < 3`
via conditional-UPDATE + in-memory cooldown. `committed_on` surfaces
where `committed_at` did.

### 4.7 Cross-cutting

- Shared free-text notice: "Don't put your name or personal details —
  yours or a classmate's — in answers. Your work is stored under your
  handle, not your name; your instructor can still connect your handle
  to you for grading."
- Identity-sweep test (§7.5); telemetry posture verified (no SDKs, no
  log drain — recheck at cutover, error-object logging, in-memory rate
  limiting, cookie carries only the code id); stale preview deployments
  deleted at cutover.

### 4.8 `enrollment_open` removal — full consumer inventory

(a) `app/page.tsx` smart-landing: **new rule — signed-out → `/hw`**
(inline SignInCard first-visible; `/setup` is reached from the code
email + `/help` + week-1 slide, no longer the default landing);
(b) `OverviewTab` phase pills + "N enrolling" stat removed (§4.5);
(c) `POST /api/admin/enrollment` route **deleted**; (d) `SECTIONS_SELECT`
(`lib/core/sections.ts`), roster `assemble.ts`, `content/site.ts`, and
`GET /api/sections` (kept for admin pickers; column + "signup form"
comment removed); (e) `seed_core.py`/`import_core.py`/`export_core.py`
lose the `enrollment_open` special-casing; `data/sections.json` cleaned;
(f) OPERATIONS §5 (lock enrollment) + two-phase-login docs deleted.

## 5. Scripts (`scripts/`)

### 5.1 Deleted

`import_roster.py`, `provision_week.py`, `export_students.py`,
`scripts/roster.csv`, their tests, GitHub-token env handling,
`.github/workflows/db-backup.yml`.

### 5.2 Reworked exports (handle-keyed, date-only)

`export_grades.py`, `pull_responses.py` (incl. `--participation`), new
`export_accounts.py` (handle, section, chips incl. never-signed-in,
participation, note-set — the weekly glean + at-risk twin).

### 5.3 `mint_accounts.py` (the account desk)

USC laptop; reads the official roster export (column-mapping flags) +
the mapping file; dry-run default; every action printed as a change
plan first. Shares the §2.1 fixture (alphabet/lengths/normalization)
and retries on unique violation.

- **Reconcile FIRST, every run (three-way: roster ↔ mapping ↔ DB)**:
  non-preview DB accounts absent from the mapping ("orphans" — e.g., an
  unrecorded admin Add: prompt to adopt with name/email or delete) and
  mapping rows without a DB account (re-mint or mark dropped) are
  **hard stops with a repair listing** before any minting.
- **Mint / `--sync`**: new people → mint; section changes → apply +
  list; missing people → drop candidates (per §2.2.6: status flip only
  until the add/drop deadline; re-appearing dropped person →
  **reactivate same handle**). **Mass-change guard**: refuses when
  moves or drops exceed ~10% of a section without `--force` ("a wrong
  section column shows up here as mass moves — answer N").
- **`--rebuild`** (§2.8): recreate all accounts from the mapping, same
  handles, fresh codes, emit one merge file.
- **Outputs**: mapping (status column, never-deleted rows), merge CSV
  (designated local folder; deleted after Sent-count verification),
  cards (only for `first_login_on IS NULL` accounts), lookup sheets
  (shared per-instructor via OneDrive).
- pytest fixtures: fresh mint; sync add/move/drop; re-run idempotency;
  reconciliation hard-stops (orphan DB account, orphaned mapping row,
  forked/stale mapping); reactivation; mass-change refusal; rebuild;
  duplicate-email roster rows; malformed mapping refusal.

### 5.4 `github_invites.py`

Local-only; validates usernames exist; invites; re-sends expired;
reports accepted/pending/invalid. Never touches the DB.

### 5.5 `purge_term.py` (end of term)

Uses the **shared table-set helper** (§7): truncates the inbound-FK
closure of `accounts` ∪ `{eval_cache}`, then **deletes all non-preview
`accounts` rows** (cascading their `access_codes`) — the full-purge
decision includes the root rows (handle + dates would otherwise remain
joinable to the OneDrive mapping). The two `preview_owner` rows are
kept with re-minted codes and NULLed `instructor_note`. Prints its
work; confirm-gated + `--dry-run`.

## 6. Out-of-app collection (survey + Brightspace) + syllabus

- **Pre-Course Survey** (pre-term; a **USC Qualtrics** form as of
  2026-08-14, Brightspace before that — both USC systems, so the §1.2
  determination is unchanged). ONE form: profile/background AND the
  GitHub username (due before the flip). Its own text carries the
  point-of-collection notice: *"By providing your GitHub username you request an invitation
  to the course GitHub org; your account will be visible to other
  course members as an org member; a course-only/pseudonymous account
  is fine."* (Every invite is thereby demonstrably student-requested
  with informed notice.) The form must also ask for USC email/ID as a
  required question — that is what makes the non-submitter chase
  possible on Qualtrics (§2.3).
- **Brightspace items** (pre-term): per-week artifact assignments
  (Complete/Incomplete; "one file, evidence on the first screen"; format
  varies per week). Each instructor checks their own sections' weekly
  artifacts. No handle-linking item; no content zips (GitHub-only
  distribution, §2.3).
- **Syllabus** (`course_contents`) — **COMPACT set (Peng, 2026-07-26:
  disclose what's needed, don't over-emphasize; FERPA imposes no
  syllabus-disclosure duty here — the compliance work is done by the
  architecture and the recorded §1.2 determination, and USC's annual
  FERPA notice covers student rights).** The lines live in their
  natural syllabus sections, not a privacy section:
  - **Course Tools ¶** (~5 sentences): "We use a course web app for
    practice quizzes and in-class questions. It is pseudonymous by
    design: your account is a random handle + access code, and the app
    stores no names, emails, or IDs — I keep the only list connecting
    handles to students, in USC systems. Treat your access code like a
    password; you are responsible for all activity on your account, and
    sharing it is an academic-integrity violation. Open-ended answers
    get AI-generated feedback; answers are sent to the AI service with
    no identifier. Don't include personal details in answers or
    check-ins (tell me if you do by accident and I'll remove it); all
    app data is deleted after the term."
  - **Grading section, one sentence**: "Participation is part of your
    grade, tracked through the app and recorded in Brightspace; if a
    technical failure ever loses a week's data, everyone receives full
    participation credit for that week."
  - **Course Materials section**: "Working with git/GitHub is part of
    the course — you need a free GitHub account (an account created
    just for this course is fine). Course repos are private after week
    2; you'll accept an invitation to the course GitHub organization
    (members can see each other's usernames)."
  - Dropped from the syllabus (not from compliance): the what-is-stored
    enumeration, the FERPA-rights pointer, the anti-phishing line, the
    standalone org-visibility item — the fuller org-visibility +
    pseudonymous-account notice lives at the **point of collection**
    (the username survey text, above), which is where it matters.
    "Accurate, never 'anonymous'" (round-2 FERPA finding) is preserved:
    the ¶ says *pseudonymous* and names the instructor's mapping.

## 7. New invariants + structural enforcement

**The enforced table set** (ONE shared helper used by `check_deident.py`
AND `purge_term.py`): the **inbound FK closure of `accounts`, INCLUDING
the root `accounts` table itself** (the table most likely to grow an
identity column) **∪ `EXTRA_TABLES = {eval_cache}`** (answer-derived
content with no FK path). The outbound direction is deliberately
excluded — `sections`/`modules`/`icw_sessions` keep their timestamps by
design. `check_deident.py` applies both checks to the whole set;
`purge_term.py` uses the same set with its documented row-level behavior
on the root (delete non-preview rows, preserve the two preview rows —
§5.5); the divergence is stated, not silent.

1. **No identity columns** on the enforced set (name%/email%/github%/
   usc%; allowlist: `instructors.*`, `cron_health.name`).
2. **No time-of-day columns** on the enforced set; `export_responses`
   view column list equals an explicit allowlist.
3. **Serialization checks**: no ISO time-of-day pattern in
   account-linked API payloads or CSV/MD exports (catches jsonb-hidden
   timestamps).
4. **Codes never in list payloads**: extend
   `access-code-exposure.test.ts` (SANCTIONED set updated).
5. **The app never receives identity**: no route accepts identity
   fields; `web/src` grep test bans identity fields outside an
   allowlist.
6. Existing invariants unchanged (strip tiers, scoping, RLS, envelope,
   layers). CLAUDE.md + ARCHITECTURE §4 updated.

## 8. Cutover sequence

1. Wipe pre-authorized (Peng, 2026-07-26).
2. Apply migration → `check_rls.py` + `check_deident.py` → stamp marker;
   rewrite `db/schema.sql`.
3. Land web + scripts changes with full test gates; update `.env`
   templates.
4. **Residue cleanup**: delete old per-student GitHub repos; delete
   `db-backup.yml` + ALL existing backup artifacts; delete stale Vercel
   preview deployments; verify no log drain; delete local `backups/` +
   `scripts/out/*` (real artifacts live on USC laptop/OneDrive only).
5. **E2E verify** (preview deploy): fixture-roster mint → login (sets
   `first_login_on`) → quiz + AI feedback → live question (submitted
   flag) → check-in → monitor/dossier/note/redact → Add + Reveal +
   Re-mint + Delete (preview-refusal) → `--sync`
   add/move/drop/reactivate + reconciliation hard-stops + `--rebuild`
   rehearsal → prod.
6. Docs (§9) + dated log.
7. **Pre-term ops** (calendared): initial mint ~1 week out → merge (≥3
   days out; verify Sent count; delete file) → cards printed
   (never-activated only) → day-before reminder → planned day-0/day-1
   `--sync` → lookup sheets shared with co-instructor → Brightspace
   items live → syllabus shipped → GitHub-flip + invite-wave dates
   calendared → Supabase Pro only if capacity requires (no PITR).
   (The §8.5 E2E also covers: open a warm-up question, confirm it is
   absent from participation on both sides.)
8. **End of term (ordered)**: final exports → **verify readable on
   OneDrive** (the purge is irreversible; there are no backups) → join
   with mapping → grades into Brightspace → `purge_term.py` →
   `check_deident.py` → remove student org members → shred lookup
   sheets/cards → **the DB is now clean for next term's mint**.

## 9. Documentation updates (same change, not after)

OVERVIEW.md (URL map, routing table: accounts/mint rows, provisioning
row deleted, landing rule), ARCHITECTURE.md (§2 auth rewrite, §4
invariants), DATA_MODEL.md (accounts model, dates, lifecycle, no
enrollment_open), ANALYTICS.md (handle-keyed exports; late-enrollee
denominator rule), OPERATIONS.md (pre-term mint/merge/cards + day-1
choreography; churn sync + add/drop-deadline rule; account desk incl.
co-instructor sheets; lost codes; weekly outreach — at-risk export +
mapping join + Brightspace Complete/Incomplete check; weekly glean =
the recovery point, on the Monday checklist; PII scrub; office-hours
flow; GitHub flip + invite waves; grading conventions; targeted-request
caution (§1.2); end-of-term ordered checklist; backups section = §2.8),
EXTENDING, CLAUDE.md, plus §4.4 content files. This plan + brief remain
the decision record.

## 10. Testing & verification

- Route tests: login (normalization, rejection copy, `first_login_on`),
  admin account CRUD (Add, Delete + preview-refusal, Reveal/Re-mint
  scoping), payload guards, submitted-flag flow, dossier/note/redact
  routes, at-risk export, section move.
- Deletion inventory: as v3 (roster/github/profile/provision test files
  + `scripts/test_import_roster.py`).
- Static guards: `layers.test.ts` (+`core/pacific.ts`),
  `access-code-exposure.test.ts`, preview suites; **the shared
  identifier fixture consumed by `identity.test.ts` + mint pytest**
  (§2.1).
- scripts pytest: §5.3 matrix, exports, `check_deident.py` self-test
  (incl. direction: outbound tables NOT in the set), `purge_term.py`
  dry-run (non-preview account deletion incl. cascaded codes,
  note-NULLing, preview preservation with re-minted codes).
- Manual E2E per §8.5.

## 11. Risks & tradeoffs

| Risk | Position |
|---|---|
| Mapping file lost/forked | Three-way reconciliation hard-stops on drift; OneDrive versioning; worst case `--rebuild` + students read handles off `/me`. |
| Silent delivery failure (bounce/junk) | `first_login_on` + Never-signed-in chip → week-1 chase list; cards for unactivated only. |
| Mail-merge misdelivery | Roster-sourced addresses; Re-mint on report (distinct subject; old code dies instantly). |
| Day-1 codeless students | Choreography §2.2.3: reminder emails, card packs at lecture 1, session-1 warm-up (counting starts session 2). |
| Late enrollees | Bounded by sync cadence + emergency Add; denominator fairness via `created_on`. |
| Churn-window drop mistakes | No deletions until after add/drop deadline; status-only mapping; same-handle reactivation; mass-change guard. |
| Total DB loss (no backups) | `--rebuild` from mapping (same handles, fresh codes, one merge) + credited week + gleans. Weekly glean = RPO, on the Monday checklist. |
| Lost codes | Two-session redundancy, `/me` Reveal, per-section instructor desk with shared sheets. |
| Free-text PII | Notice + syllabus + **per-row redaction on discovery** + term purge. |
| Instructor-typed PII in notes | Editor hint; PII-scrub sweep includes notes; purge NULLs them. |
| Physical artifacts (cards/sheets) | Gradebook-grade custody, shred deadlines (§1.3.8). |
| In-class "who hasn't submitted" shows handles | Lookup sheets + click-to-copy + find-by-handle. Accepted. |
| GitHub flip | Forcing function via graded week-2 readiness artifact + due items; runway + validation + re-invites + dual chase lists; BOUNDED bridge (one BCC/week/section, one-week limit, logged as at-risk signal). |
| Weekly artifact checking at 350 | Complete/Incomplete + first-screen rule + per-instructor split. |
| Serial ordering; small cells; org member visibility | Documented accepted residuals (§1.3). |

## 12. Review log

### Round 1 (2026-07-26) — five axes vs v1; all findings dispositioned;
the lock/purge cluster drove the v2→v3 pre-assignment pivot (§2.7).

### Round 2 (2026-07-26) — five axes vs v3; pivot VALIDATED on every
axis; all NOT SATISFIED pending the following, now folded into v4:

- **FERPA** (2 MAJOR, 4 MINOR): per-row PII redaction + scrub runbook →
  §2.4/§4.5/§1.3.1; syllabus item 1 accuracy (pseudonymous, not
  anonymous) + full researched 7-item language set → §6; recorded
  99.31(b)(1) determination (not (b)(2)) + targeted-request caution →
  §1.2; instructor-note hint/purge → §2.4/§5.5; merge-file/Outlook/
  physical-artifact handling + plaintext-code rationale corrected →
  §1.1/§1.3.8/§2.2; purge-before-export verification + pg_dump deadline
  → §8.8/§2.8. Compliance theory validated with citations (PTAC
  de-identification + 2014 online-services guidance; USC faculty
  guidance permitting unique student codes).
- **Logistics** (3 MAJOR, 4 MINOR): three-way reconciliation + admin-Add
  discipline → §5.3/§2.2.7; add/drop-deadline rule + status-only
  mapping + same-handle reactivation → §2.2.6; `--rebuild` + glean-as-
  RPO on the Monday checklist → §2.8/§5.3/§9; mass-change guard →
  §5.3; day-1 card logistics + Sent-count verification → §2.2;
  co-instructor lookup-sheet sharing → §2.2.1; calendared mint/sync →
  §8.7.
- **Pedagogy** (3 MAJOR, 4 MINOR): `first_login_on` + Never-signed-in
  chip + week-1 chase → §2.2.4; day-1 choreography + session-1 warm-up
  → §2.2.3; late-enrollee denominator via `created_on` → §2.4;
  loss-policy framing verdict (sound; insurance wording) → §6.5;
  download-your-work honesty → §2.4/§4.3; instructor-note guard →
  §2.4; At-risk filter retained → §2.4/§4.5; Brightspace
  Complete/Incomplete in weekly triage → §2.4/§9.
- **Architecture** (5 MAJOR, 2 MINOR): `enrollment_open` full consumer
  inventory + landing rule → §4.8; shared TS/Python identifier fixture
  + Python retry parity → §2.1; normalization rejection (not mapping) +
  alphabet-valid reserved handles `S-PREVWP`/`S-PREVWY` → §2.1/§3.3;
  three-way reconciliation (converged with logistics) → §5.3;
  enforcement set = inbound FK closure ∪ {eval_cache}, one shared
  helper → §7/§5.5; Delete preview-refusal → §4.5; note
  payload/purge/hint resolved → §2.4/§4.1/§5.5.
- **Ease-of-use** (2 MAJOR, 6 MINOR): `first_login_on` chip (converged)
  → §2.2.4; card spec/custody/targeting → §2.2.2/§1.3.8; subject-line
  constant + junk note → §2.2.3/§4.2; handle-shape detection + handle
  purpose sentence → §2.1/§4.2; re-mint distinct subject → §2.2.3;
  landing rule after enrollment_open → §4.8; flexibility clause
  insurance framing → §6.5; not-an-archive line + final-week download
  nudge → §2.4/§4.3.

**Also folded post-round-2 (Peng)**: GitHub is required curriculum; no
Brightspace content mirror (ad-hoc zip bridge only); org member
visibility = normal cohort visibility (§2.3, §1.3.3, §6.6).

### Round 3 (2026-07-26) — five axes vs v4:

- **FERPA: SATISFIED** (2 MINOR, folded): point-of-collection notice in
  the username survey text → §6; purge scope disambiguated (delete
  non-preview `accounts` rows; closure includes root) → §5.5/§7.
  Verdict includes: the required-GitHub decision is FERPA-sound (no
  education records reach GitHub; the pseudonymous-account allowance
  puts the only disclosure under student control).
- **Pedagogy: SATISFIED** (2 MINOR, folded): week-2 artifact as git
  evidence + GitHub stage kept in `/setup` + bridge-use logged as
  triage signal → §2.3/§4.4; warm-up "doesn't count" toggle
  (`icw_sessions.is_warmup`) + ANALYTICS rounding notes → §2.2.3.
  Verdict: GitHub-as-curriculum is better pedagogy than the mirror.
- **Logistics: NOT SATISFIED** (1 MAJOR, 3 MINOR, all folded): the flip
  needed a forcing function + a bounded valve → §2.3 (week-2 readiness
  artifact; one-BCC-per-week bridge, one-week limit, triage logging);
  late-add GitHub chain → §2.3/§5.4; ZIP copy → §2.3; purge ambiguity
  → §5.5.
- **Ease-of-use: NOT SATISFIED** (1 MAJOR — converged with logistics —
  4 sub-parts + 2 MINOR, all folded): due items weeks 1–2, week-2
  evidence artifact, pre-flip `/hw` note, survey non-submitter chase →
  §2.3; email/card carries the `/setup` link → §2.2.3; ZIP failure
  copy → §2.3.
- **Architecture: NOT SATISFIED** (1 MAJOR, 2 MINOR, all folded): the
  §5.5/§2.4/§6.7/§7 purge contradiction resolved (root-included
  closure; delete non-preview rows; preview parenthetical fixed) →
  §2.4/§5.5/§7; redact = content-clear, hash-before-clear → §2.4;
  late-enrollee rule extended to the quiz denominator → §2.4.

### Round 4 (2026-07-26) — logistics, ease-of-use, architecture verify
the round-3 fold-ins: **ALL THREE SATISFIED. Final tally: 5/5 axes
SATISFIED after 4 of the authorized 10 rounds.** Their closing minors,
folded: week-2 artifact claim softened to "account + git use" with
three-layer chain coverage stated + fork-step link as the how-to →
§2.3; §8.8 "DB clean for next term" close + §10 purge-test scope + §11
flip-row consistency → §8.8/§10/§11; day-1 checklist "warm-up toggle
ON" line → §2.2.3; `is_warmup` added to the §3 migration inventory +
excluded from BOTH sides of participation math with a unit test +
E2E step → §3.6/§2.2.3/§8.

**The plan is final pending Peng's sign-off. No implementation has
begun.**

## 13. Scope notes

In scope wherever it serves the two hard constraints: paid tiers (only
if capacity requires; never for backups), pedagogy adjustments (the
flexibility clause and session-1 warm-up are the exemplars). Still out:
Brightspace API integration; USC SSO.
