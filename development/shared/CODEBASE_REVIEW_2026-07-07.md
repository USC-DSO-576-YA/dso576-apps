# DSO-576 codebase review — 2026-07-07

Four parallel review agents (architecture/code-quality · product/semester-lifecycle ·
offline-machinery · content-formats/LLM) swept the whole repo the day after the
consolidation cutover. This is the synthesis, with my own triage as final judge:
what's worth doing, what isn't, and why.

**Headline:** the app is genuinely in good shape for a one-day, many-agent build —
machine-enforced layer boundaries, uniform HTTP error handling, unique-constraint
concurrency on every hot write, disciplined rubric-never-to-client tiering, honest
LLM timeout/fallback/cache, near-zero TODO debt. The risk is **not** the core loop.
It concentrates at (a) two small LLM-security holes, (b) the two ends of the
semester (week-1 burst, term-end archival), and (c) documentation/schema that drifted
during the marathon. Most of it is small.

A companion batch of fixes was applied the same day — see
`development/log/2026-07-07-review-fixes.md`. Items marked ✅FIXED were done then;
the rest are logged here as the standing backlog.

---

## Triage tiers

- **P1 — before term (2026-08-24).** Correctness/security/data-capture that is
  cheap now and expensive or impossible later.
- **P2 — early/mid term.** Real friction; can land in the first weeks.
- **P3 — when convenient / only-if-reusing.** Polish, or cost only paid by a second
  course or a third question type.
- **SKIP — explicitly not worth building** (my judgment; reasons given).

---

## P1 — before term

### Security (both ✅FIXED this session)
1. **LLM prompt injection from the student answer.** The rubric (never sent to the
   browser by design) is placed in the same LLM message as untrusted student text
   with only `[RUBRIC]`/`[STUDENT ANSWER]` bracket headers between them and no
   escaping. A crafted answer can forge a `[RUBRIC]` header, override instructions
   (student text sits last = max instruction weight), exfiltrate rubric text into
   feedback that is then **cached cross-student** and shown in the browser — defeating
   the whole NEVER_CLIENT discipline. Also `llm.ts` fell back to `msg.reasoning`,
   which could ship raw chain-of-thought as "feedback". *Fixed:* system-prompt data/
   instruction rule, bracket-header sanitization of the answer, trailing re-assertion,
   rubric-substring output scrub, removed the reasoning fallback, malicious-fixture
   tests. (llm.ts, llm-config.ts)
2. **`eval_cache` never invalidated on question/rubric revision.** Cache key is
   `(question_id, answer_hash)`; the documented revision flow keeps the question UUID,
   so tightening a rubric or fixing a wrong ideal-answer mid-semester serves *old*
   feedback forever. *Fixed:* `seed_questions.py` now purges `eval_cache` (and nulls
   stale `choice_explanations`) for any question whose prompt/ideal/rubric/choices
   changed — the documented manual SQL step is gone.

### Classroom reliability
3. **Rate limiter keyed by IP on `/api/class/submit`.** ✅FIXED — re-keyed by
   `student_id`. Campus Wi-Fi NATs a whole room behind one egress IP; 40 students
   autosaving (800ms debounce) → 429 storms exactly during the live question. Identity
   is resolved one line earlier, so student-keying is free and correct; IP-keying stays
   on anonymous login/signup where it belongs.
4. **Up-to-30-minute quiz-advance lag at class start.** ✅FIXED — cron was hourly
   (`0 16-22`); a 12:30 class saw last week's quiz until 13:00. The Vercel project is
   on the **Hobby tier**, which rejects sub-daily crons (a `*/15` attempt was refused
   at deploy), so the fix is 8 **daily** crons aligned to each class-start time in both
   PDT and PST (16:31/18:01/19:31/21:01 + 17:31/19:01/20:31/22:01 UTC) — ~0 lag at
   class start, off-season entries are idempotent no-ops. A Pro-tier `*/15` would be
   simpler if the plan is ever upgraded.

### Data capture (gets impossible after first roster import)
5. **No LMS/USC student-ID column anywhere.** (VERDICT: No need, because the prefix of USC email is already a unique ID that I can match with. That does not change.) `uscId()` is just the email local-part
   for repo names; every export keys name+email; Brightspace joins on `OrgDefinedId`.
   The August registrar CSV almost certainly carries the ID — capture it at *first*
   import (one nullable `students.lms_id` + one header mapping in `import_roster.py`
   and the Roster CSV import) or someone hand-matches 200 names in December.
   **NOT auto-fixed** — needs the real registrar CSV header + a migration; do it as the
   first pre-term task. Effort M.

### Schema/contract truth (the agent contract points at these)
6. **`db/schema.sql` was a chimera** — had the not-yet-applied `preview_owner` but
   still the *legacy* `icw_submissions` and none of the four consolidation tables.
   ✅FIXED — rewritten to the live 20-table shape; `db/README.md`, `DATA_MODEL.md`,
   `CLAUDE.md` (stale "migration pending"), and `OVERVIEW.md` (stale landing-page row)
   reconciled; migration file annotated with per-piece APPLIED markers.

### Operational safety nets (documentation)
7. **No backup story and no secrets-rotation runbook, anywhere.** ✅FIXED (documented)
   — OPERATIONS now has Backups (confirm Supabase tier; weekly `pg_dump` if no PITR)
   and Secrets (var → where → expiry → blast radius; `GITHUB_PROVISION_TOKEN` PAT
   expiry must be calendared, `SESSION_SECRET` rotation signs everyone out). The
   *decision* (which backup tier) is still Peng's to confirm — the doc flags it.
8. **`import_core.py` silently re-opens locked enrollment.** ✅FIXED — the section
   upsert is now presence-aware (only writes `enrollment_open` when the JSON row has
   the key), so the documented "edit calendar.csv → import_core" workflow can't flip
   every section back to self-signup mid-term.

---

## P2 — early/mid term

9. **GitHub provisioning has no retry/backoff.** (VERDICT: Do this, retry after failure with jitter, as you recommend, to get around rate limits.) Any non-2xx throws → `error` row;
   a "provision now in class" moment hits GitHub secondary rate limits and leaves a
   pile of errors. The idempotent re-click backstop exists. *Fix:* honor
   `Retry-After`/403-secondary with 1-2 jittered retries in `core/github.ts`. Effort M.
   **Not in this batch** (needs live GitHub testing to get backoff right). P2.
10. **Wrong-org fallback is silent.** `resolveOrgForSection` swallows DB errors and
    defaults to Peng's org with a `console.warn` — a Yeganeh student could land in the
    wrong org. *Fix:* fail loudly (error row) instead of defaulting; add a pre-term
    "provision the preview student in each section" smoke check. Effort S. P2. (VERDICT: Makes sense, think about how to do this best for usability and implement.)
11. **`/help` covered zero real week-1 failure modes.** ✅FIXED — added account/repo
    FAQs (no invite, dead code, GitHub typo, "email already has an account", repo 404).
12. **No projector/presentation view for live class.** The only live view shows student
    names + non-submitters + reveals the MCQ answer — projecting it is a privacy
    incident; students never see the tally/answer. *Fix:* an anonymous presentation
    mode (big question, response count, anonymous tally, reveal toggle) + a "live
    question open" banner on `/hw`. Effort M. **Highest-value new feature** — the
    flagship classroom moment, twice a week × 5 sections. P2 (before first class ideally). VERDICT: I don't plan to do many such tallies, can just do raise of hands in class if I needed that. However, nice to have a feature like that if it is simple, for example a class vote or something like that or simple multiple choice open ended. Like poll everywhere, but don't need to do crazy things.
13. **`seed_questions.py` had no `--dry-run`; silent authoring gaps** (topic_group
    typos, difficulty range, duplicate choice ids, misspelled optional keys).
    ✅FIXED — `--dry-run` added; CI now smoke-validates data-file edits with no DB.
14. **Short-answer banks live outside the repo** (`BANKS_DIR = ../mock interviews`,
    gitignored). Only Peng's laptop can re-seed quizzes; the "DB is a projection of
    files" claim is false for SA content. *Fix:* vendor/snapshot the two markdown banks
    into `data/banks/`. Effort S. P2. **Not auto-fixed** (large files; Peng's call on
    where the canonical copy lives). VERDICT: No, have everything live inside repo, not on my laptop. Canonical copies should not be outside repo. Those current questions are just test ones. Don't have any real quiz questions yet. 
15. **Term-end archival gap.** `reset_test_data.sql` deletes every real student's term
    of work with no documented export-first step. ✅FIXED (documented) — OPERATIONS
    now orders archive (`export_grades --all`, `pull_responses --all --participation`,
    `pg_dump`) *before* reset, and the reset header warns. A dedicated `archive_term.py`
    is still worth writing closer to December (P2 → P1 by November).
16. **`{error:true}` discards LLM error detail; no replay path.** Instructor is blind to
    why an eval failed (timeout vs 429 vs empty). *Fix:* store the error message +
    timestamp; add `scripts/replay_eval.py` and an admin "force re-evaluate" that clears
    the item *and* its cache row. Effort S. P2. **Not in this batch.** VERDICT: Do it in a way that makes it easy to debug if students raise issue. If it doesn't get an AI response, we can retry. Open router has multiple providers. I won't manually debug these. 
17. **Section move: silent, three unwarned side effects** (participation denominator
    resets, orphaned attempt, cross-org repo stranded). *Fix:* a confirm dialog listing
    the effects; optionally store `moved_at` and floor the denominator. Effort M. P2. VERDICT: Sounds good.

18. **GitHub-typo repair trap:** fixing a valid-but-wrong username doesn't re-invite
    (the row is `invited`, forever skipped) — corrected student never gets access and a
    stranger may hold a pending invite. *Fix:* flip affected `cw_repos` rows to `error`
    on username change; revoke old invite. Effort M. P2 (security-adjacent). VERDICT: Do this. Think about robustness to all kinds of student input failures in week 1. 
19. **Shared client fetch hook + normalize the 4 bare-JSON routes.** `/api/auth/me` is
    re-fetched 6 ways; 11 components hand-roll loading/error/retry; response shape split
    (`{ok:true}` vs bare) already caused a client drift bug. A `useApiGet`/`useStudentAuth`
    pair deletes ~300 lines, makes the shape check uniform, and makes the client logic
    testable. Effort M. **The one refactor that pays down several findings at once.** P2. VERDICT: Do this, and all refactors that improve code. 
20. **`provision_week.py` / `import_roster.py` missed preview exclusion + dead retry.**
    ✅FIXED — `preview_owner is null` filters added; `ensure_code` collision-retry
    rewritten as `ON CONFLICT DO NOTHING`.
21. **`answered.py` is a parity contract with a ghost** (points at a nonexistent
    `answered.ts`; CI's only Python test tests unused code). ✅FIXED — docstrings
    repointed at the inline logic in `attempt.ts`; CI gained real no-DB smokes. Adding
    pure-function tests for `seed_core.validate`, `import_roster.read_roster`, etc. is
    still worth ~a day. P2.
22. **Real USC registrar fixture + `read_roster` tests.** The CSV header detection is
    guessed; the only fixture can't even pass `resolve_sections`. Get one real export,
    `--dry-run` it, commit a sanitized fixture. Effort S. P2. Pairs with #5. VERDICT: Put in documentation clearly what to do when locking down and make that system robust. Verify first before deleting or overwriting things, and can undo last action. 
23. **Emailing 200 codes is undocumented.** ✅FIXED — OPERATIONS §6 now has the
    mail-merge recipe (Roster CSV, USC Outlook, delete after, Reveal fallback).

---

## P3 — polish / only-if-reusing

- **Component file-splits** (QuizApp 1012, RosterTab 938, LiveClassTab 695) — multi-
  component files already; mechanical split helps the next agent's merge surface. S–M. VERDICT: Do this and other architectural improvements.
- **Term-config module** — three hardcoded `2026`s (`currentWeek.ts`, the `schedule.ts`
  code fallback, `quiz_schedule.csv`) misbehave *silently* in Fall 2027. Collapse into
  one `lib/core/term.ts`; delete the code-schedule fallback after week 1. S–M. **Put on
  the next-term checklist** — worst failure mode is quiet. VERDICT: Yes, make it robust for future terms. 
- **Third-instructor readiness** — `'ps'|'ya'` hardcoded in 5 TS spots; DB is generic.
  One `instructors.ts` constant. M. P1 *the moment a third instructor is planned*
  (a missed site fails silently: unknown scope → cookie rejected). VERDICT: Yes, make this more robust. 
- **Dead `verdict` columns/types**, stale schema comments, `type` field ignored in
  mcqs JSON, per-module-only `source` ids ambiguous in logs (namespace new ones
  `Q14-MCQ-01`), stale "~235-token" caching comment (real prompts 1.3–4.7k tok — re-test
  provider prefix caching for free savings), rubric-fold ships interviewer probes
  (~40% wasted tokens). All S, all P3. VERDICT: Fix as appropriate. 
- **Node version skew** (CI 20 / local 24 / no `engines`), gitignored `uv.lock`,
  duplicated `load_quiz_schedule`, unused imports, left-join sections in grade export,
  `export_responses` view lacks the preview filter (convention-only today). S each.
  VERDICT: Fix. 
- **Accessibility gaps in the quiz** (reveal + async AI feedback render with no
  `aria-live`/focus move — a blind student hears nothing on commit; no autosave
  indicator; radiogroup labeled "Answer options" not the prompt). /class is exemplary;
  port its patterns to /quiz. S each. P2-ish for the affected student, listed P3 by breadth. VERDICT: fix and make more accessible to all students. 
- **MCQ `.choice` rows lack a 44px min tap target** (the primary phone control). S.
VERDICT: Fix. 
- **New question type** fans out across ~9 files (closed `type` enums in DB/TS/UI).
  A per-type registry — only if a third type is actually planned. M.
  VERDICT: Yes, make more robust. Could have more quiz question types later. 
- **icw vs quiz MCQ primitives duplicated** (with drift: ≥2 vs exactly-4 choices).
  Extract shared `Choice`/`scoreMcq` opportunistically; do NOT unify the two models.
  VERDICT: it's okay the two are different. MCQ in fact I probably would have some 5 choices, so exactly-4 choice is too constraining. 

---

## SKIP — explicitly not worth building (with reasons)

- **SMTP/auto-email of codes** — one merge per term; deliverability + secret-handling
  risk exceed the benefit. Document the merge instead.
- **WebSockets/Supabase Realtime for /class** — ~50 req/s of point reads is well within
  budget at 200 students; a rewrite buys nothing.
- **Composite participation score / in-app letter grading** — the "two plain columns"
  decision is locked and right; grade policy belongs in the instructor's spreadsheet.
- **A term/semester dimension in the data model** — archive-then-wipe is the correct
  shape for one course; multi-term rows complicate every uniqueness constraint for zero
  in-app payoff.
- **Resurrecting the QR overlay** — deleted for cause; the `/hw` live-banner is the right
  discovery mechanism.
- **A provisioning cron** — deliberately deleted; on-demand + idempotent re-click is right.
- **Automatic AI re-grading of all affected answers after a revision** — expensive and
  unpredictable; the targeted `eval_cache` purge + MCQ re-grade covers the real need.
- **In-app homework autograding / CI on student repos** — GitHub-side territory; a
  lightweight `audit_repos.py` completion signal (repo exists / invite accepted / last
  push / commit count) is the 80/20 if homework completion ever neeYods to be a grade column.
- **Student-facing gradebook in the app** — grades live in Brightspace; duplicating
  creates reconciliation bugs.
- **Embedding-similarity eval cache** — free-text answers rarely collide; the cache's
  real job (idempotent retry) already works; not worth it for ungraded practice.
- **Unifying the quiz and in-class question models** — genuinely different lifecycles;
  unification forces the richer field model onto the quiz eval pipeline for no user gain.
- **mypy --strict across scripts** — M effort, modest payoff; a `ruff check` is the S
  win that catches the real stuff. VERDICT: Do the ruff check. 

---

## What's healthy (verified, keep as-is)

Layer architecture + its enforcing test; the single HTTP guard; concurrency via unique
constraints + 23505 on every hot write; LLM commit never blocks on eval (`after()`),
failures store `{error}` without touching the answer, hard timeout + ordered model
fallback with recorded provenance; server-authoritative live-class clock with offset
correction + autosave grace + auto-submit-at-close; importer transaction discipline
(all-or-nothing) vs deliberate per-row provisioning commits; idempotency claims all
verified against real unique indexes; RLS-in-same-transaction for every new table;
honest, reverse-ordered down-migration; the weekly grading/analytics path is the
best-documented workflow in the repo; mobile (16px inputs, 44px buttons, two-row bar,
no h-scroll) and outage behavior are solid; post-reset stale cookies die correctly.
