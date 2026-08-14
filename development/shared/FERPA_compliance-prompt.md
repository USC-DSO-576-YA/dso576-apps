# FERPA compliance redesign — definitive brief & decisions

*(Peng's requirements, preferences, and decisions for the FERPA
de-identification migration — the authoritative snapshot as of 2026-07-26.
Engineering plan: [`FERPA_DEIDENT_PLAN.md`](FERPA_DEIDENT_PLAN.md).
**Nothing is implemented until Peng signs off on the full plan.**)*

## The problem

The course app stores identifiable student records on third-party services
that do not contract with USC and are not behind USC SSO — Supabase (names,
USC emails, GitHub usernames, profiles, check-ins, answers, grades, AI
feedback), Vercel (serves it), GitHub (per-student repos named after
students; DB backup dumps as Actions artifacts), OpenRouter (receives
open-text answers). FERPA requires identifiable education records to live
only in Brightspace / USC-approved storage (USC OneDrive, USC laptop).

## The compliance strategy

**De-identify everything outside USC systems.** The app keeps working, but
every record on Supabase/Vercel/GitHub is keyed only to a random
pseudonymous account. The account↔identity mapping lives exclusively in
Brightspace. Anything graded or identifiable moves to Brightspace. Target
property: **even a full compromise of Supabase/Vercel/GitHub cannot be
traced back to any person.**

## Working decisions (Peng's current best thinking — NOT immutable)

**The only hard constraints are: (a) FERPA compliance — no identifiable
student records outside USC-approved systems — and (b) teaching students
well.** Everything below is the current best design for satisfying both;
reviewers and the plan may propose better alternatives where one serves the
two hard constraints better (e.g., assigning accounts up front via USC
email mail-merge instead of open signup + Brightspace linking is a
legitimate alternative to weigh). Don't invent artificial constraints.

1. **Pseudonymous accounts.** An account is a random code — no name, no
   email, no GitHub username, **no self-chosen nickname** anywhere in the
   app. Codes longer than the current 8 chars so they can't be guessed.
2. **PRE-ASSIGNED accounts (decided 2026-07-26, superseding the earlier
   open-signup + Brightspace-linking design)**: Peng gets rosters early.
   Accounts are minted from the official roster on the USC laptop before
   term; who is in which section and their USC email all come from admin
   data. Codes are delivered by USC-email mail-merge; students who can't
   yet access USC email are **hand-provisioned in person** (printed code
   card). There is **no self-signup** — no auto-generation of accounts
   from the internet; access code is the only way in. Rationale: removes
   the whole linking/lock/purge failure cluster (students messing up
   linking, losing accounts, purge-script mistakes). Some in-person
   friction accepted.
3. **The identity mapping** (name/email/section ↔ pseudonym) is produced
   at mint time and lives only on the USC laptop / USC OneDrive. The
   grading/participation join happens offline against it. The app never
   stores identity; delivery email addresses are used by Outlook, not
   stored in the app.
4. **Roster churn**: re-run the mint script against the latest roster —
   new enrollees get minted + emailed/handed codes; dropped students are
   listed and deleted by the professor. Section moves mirror official
   enrollment (admin/script only — no student self-service needed).
5. **Lost codes**: still signed in somewhere → reveal own code on `/me`;
   otherwise ask the professor (in person or from USC email), who looks
   up the handle in the mapping and uses admin Reveal / Re-mint.
6. **Code sharing / impersonation**: accepted residual risk; the student is
   responsible for activity under their account (syllabus policy). Cannot
   be prevented for willing collusion.
7. **Profile info moves out**: preferred name, background, interests,
   goals — collected via the out-of-app Pre-Course Survey (a USC Qualtrics
   form; was Brightspace until 2026-08-14 — both are USC systems, so the
   analysis is unchanged). The app's profile page and
   `student_profiles` table are removed. **`/me` stays** — students still
   see their past responses, history, and check-ins; check-ins and the
   whole current teaching surface stay in-app, just pseudonymous. Ideal
   outcome: *do what I currently do* pedagogically, stripped of identity.
8. **Free-text self-identification is the student's choice** — a notice
   asks them not to include personal details; no engineering beyond that.
9. **No timestamps STORED for student activity.** The app may check dates;
   student-linked rows store at most a DATE (Pacific), never time-of-day.
   Grading completeness works off the section's quiz advancing at the due
   date. Mechanics that genuinely need clock time (live-question window =
   instructor action, session-cookie expiry = inside the cookie, cron
   heartbeat) keep it on non-student rows. Yes this requires code changes —
   everything is under development; make it right.
10. **GitHub: no per-student repo provisioning, ever.** Students clone
    shared per-week course repos. Weeks 1–2 public; later weeks private —
    students provide a GitHub username **via the Pre-Course Survey**
    (a USC Qualtrics form — never the app) and are invited to the org for read access. **A GitHub account
    is required course infrastructure** (free; a course-only/pseudonymous
    account is explicitly fine — the student controls what identity they
    expose). **No Brightspace mirroring of course content** (decided
    2026-07-26 — maintaining weekly zips is a pain; avoid it): the
    fallback for a stuck student is an ad-hoc zip from USC email. Org
    member-list visibility is accepted as normal cohort visibility —
    these students take all their classes together and already know each
    other; members are removed from the org at term end. Pushing is not
    required for grading; students may keep their own repos, unmaintained
    by me. **Using git/GitHub is part of the course's learning
    requirements** — students must work with GitHub (clone, work in
    repos) as curriculum, not merely receive files; GitHub-only
    distribution is therefore pedagogically correct, and the ad-hoc zip
    fallback is a temporary bridge for a stuck student, not an alternate
    path through the course.
11. **Graded submissions go to Brightspace**: weekly homework = one
    easy-to-check artifact, **format varies per week** (defined in that
    week's instructions; could be a result file, could be a zip). Project
    submissions likewise. The app holds only anonymized practice work.
12. **OpenRouter is acceptable**: it receives answer text only, unlinked to
    any person.
13. **Local artifacts** (exports, mappings, backups) live on the USC laptop
    / USC-approved OneDrive only.
14. **Current data is all debug data** — wipe anything; clean rebuild, no
    data migration.
15. **End of term: full purge** of student-produced rows in Supabase.
16. **Both the app and the syllabus** (in `course_contents`) must be
    updated, and everything well tested. Design clarity first,
    implementation after sign-off.
17. **Make it right — no corner-cutting.** This is a big change; interface,
    architecture, and schema may all be redesigned cleanly rather than
    patched.
18. **No backups, anywhere (decided 2026-07-26)**: the GitHub-Actions
    `pg_dump` workflow is deleted, and Supabase backups are not relied on
    either (minimize retention everywhere). Peng **gleans what matters
    weekly** (participation exports) onto USC OneDrive — that is the only
    record. **Loss policy**: none of the app data really matters for
    grades except participation — if data is ever lost, give everyone
    good participation for that week and retry next week. The syllabus
    words participation with that flexibility, which keeps FERPA stakes
    (and backup needs) near zero by design.
19. **Scope is open where it serves the two hard constraints**: paying
    for plan tiers (e.g., Supabase Pro) is fine if it helps FERPA;
    pedagogy adjustments that make FERPA compliance much easier may also
    be considered. Nothing is "out of scope" by fiat.

## Plan refinement adopted in the engineering plan (pending sign-off)

- **Handle vs code split**: each account gets a public pseudonym
  (**handle**, submitted to Brightspace, shown in admin/exports) separate
  from the secret login **code** (12 chars). Keeps credentials out of
  Brightspace and grading exports; re-minting a code doesn't break the
  link. See plan §2.1.

## Review protocol (Peng's instruction)

After drafting, the plan is reviewed by **five agents**, iterating until
each is satisfied — **up to 10 rounds total** (extended from 5 by Peng on
2026-07-26 because the design pivoted mid-review; "want to do this
right"):

1. **FERPA compliance** — audit residual identifiability/linkability of the
   architecture (Supabase, Vercel, GitHub, OpenRouter, logs, backups).
2. **Logistics simplicity** — will the semester run smoothly with minimal
   professor overhead (registration, linking, lock, late adds, lost codes,
   weekly artifacts at ~350 students, GitHub flip, grading joins)?
3. **Educational/pedagogical effectiveness** — preserve tracking
   participation, encouraging students who fall behind, quick pulse of the
   class, office-hours support, incentives.
4. **Cleanness of architecture** — good refactoring, clean schema and
   structure that make sense (no vestigial identity-era constructs).
5. **Ease of use for students** — friction of codes/handles, linking,
   submissions, recovery; first-week onboarding.

Findings + resulting revisions are recorded in the plan (§12). Peng signs
off on the final reviewed plan before any implementation.
