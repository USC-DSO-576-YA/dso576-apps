# DSO-576 codebase review #2 — 2026-07-08 (the overnight verdict-implementation session)

Companion to `CODEBASE_REVIEW_2026-07-07.md`. That doc carried Peng's VERDICT
annotations; this session **implemented every verdict** (six commit waves,
`b49298b..b39b252`), then ran five fresh review agents over the final tree
(architecture · robustness · student experience · instructor + course-support
with the syllabus · offline machinery/content/LLM) and **implemented the
high-value findings the same night**. This doc is the synthesis, with my triage
as final judge. Everything below is live at https://dso576.vercel.app and
e2e-verified via API against production.

**Baseline at close:** web **692 passed + 1 skipped**, scripts **35 passed**,
ruff clean, build + tsc clean, RLS check green, working tree clean on `main`.

---

## 1. Verdict scorecard (every verdict from review #1 → done)

| Verdict item | Status |
|---|---|
| #5 LMS student-id column | **Dropped by verdict** — USC email local-part IS the join key. Recorded; off the backlog. |
| #9 GitHub retry + jitter | ✅ `githubFetch` wrapper: Retry-After/secondary-limit/5xx, ≤2 jittered retries |
| #10 wrong-org fails loudly | ✅ strict `resolveOrgForSection` → error row; never guesses an org |
| #12 simple projector/poll | ✅ `/admin/projector`: big-type, countdown, response count, anonymous tally + reveal toggles; `/hw` live banner |
| #14 banks inside repo | ✅ `data/banks/`; `BANKS_DIR` defaults in-repo |
| #16 LLM eval debuggability | ✅ failure detail `{error,message,at,attempts}` (server-only), bounded auto-retry ×3, admin force re-evaluate, `maxDuration=60`; + `prompt_version` provenance |
| #17 section-move confirm | ✅ inline two-click confirm listing the 3 side effects |
| #18 username-change repair | ✅ invited→error flip + best-effort invite revoke; input normalization (`@`/URL paste); `github_taken` copy |
| #19 shared fetch hook + envelope | ✅ `useApiGet`/`useStudentAuth`; all APIs wear `{ok:...}`; net −200 LOC |
| #22 roster lockdown + undo | ✅ import plan → confirm → timestamped backup → `--restore` (now also `--delete-inserts`, guarded) |
| P3: component splits | ✅ QuizApp 1012→189, RosterTab 969→289, LiveClassTab 695→419 |
| P3: term config | ✅ `core/term.ts` + year-consistency tripwire test |
| P3: 3rd-instructor readiness | ✅ `core/instructors.ts` — add an id + env var + DB row |
| P3: dead verdict cols, stale comments, `type` field, token trims | ✅ migration 202611 applied live; probe-trim (~23% rubric chars); type respected; 2–6 choices |
| P3: engines/uv.lock/dedupe/left-join/preview filter | ✅ all (left-join verified correct as-is) |
| P3: quiz a11y + tap targets | ✅ aria-live reveal, focus-on-commit, SaveIndicator, labelled radiogroup, 44px choices |
| P3: question-type registry | ✅ `lib/quiz/questionTypes.ts` + DB-constraint sync tripwire |
| SKIP-list ruff | ✅ configured, clean, in CI |

## 2. What the five fresh reviews found — and what got fixed tonight

### Fixed the same night ✅

- **[was P1] Hobby cron precision is ±59 min** — the class-aligned crons could
  fire *before* class start (no-op) and not again until after class ends → a
  section sees last week's quiz all period. **Fixed: lazy self-heal** — the
  quiz-attempt load advances a behind-schedule section (forward-only,
  concurrent-safe, logged as `heal`); crons are now just backstop.
- **[P2] Section provisioning could 504 mid-batch** — now chunked (15/call,
  `done/remaining` cursor, progress in the Homework tab) + `maxDuration=60`
  on both provision routes.
- **[P2] cron_health never recorded failures** — now records `error`.
- **[P2] Sections with no `meeting_time` silently never advance** — loud ⚠ row
  in the Quizzes tab.
- **[P1 student] Lost-code + typo'd-GitHub dead loop** — recovery copy now
  routes to the instructor, never in a circle.
- **[P2 student]** persistent commit-failure Retry (was a 5s toast) · auth rate
  limit 120/10s (classroom NAT) · gate-signup now points to /setup ·
  truthful "quiz stays open all week" copy · "saved answers are recorded"
  reassurance in /class · "Week's practice complete ✓ — recorded" on /quiz
  and /me · /hw shows *due before your quiz on <date>* · `github_taken`
  explained · terminology unified ("Required practice" vs /hw "Homework").
- **[P2 instructor] Reflection digest** — each past session expands in-app to
  its interesting/confusing answers (the syllabus's "adapt the next class"
  loop, previously CSV-only).
- **[P2 instructor] Ops-health card** on Overview — cron heartbeat, last 5
  quiz changes, unresolvable-schedule warnings.
- **[P2 instructor] At-risk roster filter** — union of the existing signals
  (deliberately a *filter*, not a score).
- **[P1 arch] Server-clock/countdown logic was triplicated** → one
  `useServerClock`; anti-copy deterrent deduped → `useAntiCopy`.
- **[P2 arch] components/ had no layer guard** → `components/layers.test.ts`
  (feature dirs import only shared/ + lib); violations moved to legal homes.
- **[P2 arch] hook GETs lost cold-start retry** → `useApiGet` rides `fetchRetry`.
- **[P2 scripts] seed validation gaps** (dup choice ids, missing text,
  unbounded difficulty/quiz_number) · eval-cache invalidation now includes
  `inputs` · enrich script has a fallback chain + loud all-skip failure ·
  exporters gained `--dry-run` · redundant `sources` blocks dropped ·
  `prompt_version` stored with every eval (server-only, strip-pinned) ·
  weekly `llm-slug-check` workflow (catches delisted OpenRouter models —
  **needs the `OPENROUTER_API_KEY` repo secret added on GitHub once**).

### Remaining backlog (my triage)

**P2 — worth doing early term**
- **`archive_term.py`** — the one scripted, gated end-of-term step (export →
  verify → reset). P1 by November. (Carried from review #1.)
- **`apiSend` mutation helper** — ~37 hand-rolled POST call sites remain; do it
  opportunistically when those files churn, not as a big-bang.
- **Setup-progress is device-local** (localStorage) — a student switching
  laptops mid-setup re-walks the checklist. Fine for a one-time flow; add a
  copy note or persist server-side if week-1 complaints appear.

**P3 — polish / when files churn anyway**
- Mirror the `admin/roster/` subfolder pattern for `admin/questions/` +
  `admin/liveClass/` on next churn; extract StudentLive's poll/save machine
  into a testable `useLiveSession` if it ever needs surgery.
- `didntWork` block on the setup account step; 44px targets on the quiz
  commit-confirm row.
- `import_roster` plan/apply run on separate connections (TOCTOU) — single-
  admin tool, low risk; fold into the next scripts pass.
- CI: a web lint gate (no ESLint config exists today) and a schema-drift
  smoke (apply migrations to a throwaway PG, diff vs schema.sql).
- LLM summarization of the reflection digest ("top 3 confusion themes") —
  the plumbing exists; add only if the raw list proves too long to skim.

**Explicitly NOT built (skeptic's verdicts, upheld)**
- Team-project surfaces (formation/grading/submission live in Brightspace +
  GitHub; the only candidate — read-only team/dataset display on /me — waits
  until actual confusion is observed).
- Final-exam machinery in the app (paper phases + central scheduling; the
  mock-interviews repo owns it).
- Agentic-loop practice tracker (a label is fine someday; a tracker drifts
  toward the rejected composite score).
- Everything on review #1's SKIP list stands.

## 3. Decisions — all four resolved the next morning (2026-07-08)

1. **Setup-site duplication** — ✅ RESOLVED: the syllabus (course_contents
   repo, pulled 07-08) now points at https://dso576.vercel.app as the single
   source of truth; the old `dso576-setup.vercel.app` reference is gone.
2. **`OPENROUTER_API_KEY` GitHub secret** — Peng to run one command (or say
   the word): the weekly `llm-slug-check` workflow needs its own copy of the
   key on GitHub — Actions can't read `.env` (gitignored) or Vercel's env.
   `gh secret set OPENROUTER_API_KEY -R pengshi-usc/dso576-apps` (paste value).
3. **Per-week question banks** — ✅ DECIDED per-week (aligns with the quiz-
   design v4 draft: quizzes designed per week, hundreds of questions each).
   Implemented: `data/banks/<slug>/` convention, per-week resolution first,
   loud placeholder warnings until real weekly content lands.
4. **Supabase backups** — ✅ RESOLVED: free tier has no automated backups, so
   `.github/workflows/db-backup.yml` now takes a daily `pg_dump` → private
   GitHub artifact (30-day rolling window). Needs the `DATABASE_URL` repo
   secret set once (same note as #2):
   `gh secret set DATABASE_URL -R pengshi-usc/dso576-apps`.

## 3b. Morning follow-ups (2026-07-08, commits ..9fea2c6)

Peng's morning directives, all shipped:
- **Self-heal everywhere**: the heal now runs on EVERY week-referring student
  read — `/api/quiz/attempt`, `/api/hw`, `/api/auth/me` (every page) — so the
  quiz/homework/week state is correct **the second class starts** on the
  first load; crons realigned to exact class-start minutes (:30/:00) as
  backstop. Invariant documented in ARCHITECTURE.
- **Per-week question banks** (+ flexibility for the in-flux v4 quiz design):
  `data/banks/<slug>/round{1,2}.md`; a week needs ONLY the banks its
  blueprint draws from — MCQ-less or SA-less weeks seed cleanly; placeholder
  warnings are need-driven. Expressiveness vs the v4 draft mapped in
  `development/log/2026-07-08-blueprint-flexibility.md` (spine→slot order,
  bucket→stratum pool; the one un-built gap: an optional bucket-narrowing
  tag, deliberately deferred until the design firms up).
- **Authoring made easy**: `data/banks/README.md` is the single canonical
  bank-format spec (examples pinned as parser-test fixtures); EXTENDING §1
  has the "add ONE question" quick path.
- **Backups automated**: daily `pg_dump` → private GH artifact workflow.

**All items closed** — Peng set the two GitHub secrets (07-08) and both
workflows were trigger-verified green: `llm-slug-check` (all three OpenRouter
slugs live) and `db-backup` (real 2.1 MB dump artifact). Note: the backup
workflow's FIRST run exposed a pipe-masked failure (pg_dump 16 vs the PG 17.6
server → a 170-byte empty "success"); fixed with pipefail + a pinned PG17
client + a ≥20-CREATE-TABLE sanity gate, so an empty dump can never read as
success again.

## 4. Session verification trail

- Six waves, each gated on full tests + build + tsc before commit
  (`b49298b` → `b39b252`), pushed to origin throughout.
- Migration `202611_verdict_cleanup` applied to live (verdict columns dropped,
  `export_responses` rebuilt with the preview filter); `check_rls.py` green.
- **Production e2e via API** (Chrome extension was wedged; mac browser not
  connected): admin login/state/open/close/projector tallies/force-reeval;
  student signup-code login, envelopes, strip discipline (no rubric /
  correct_choice in any student payload), class submit → tally=1, MCQ sync
  grade, **real OpenRouter short-answer eval** (feedback stored, zero
  diagnostic leakage), /hw banner on→off; page sweep all 200. Test rows
  deleted after (students/sessions/eval_cache back to pristine).
- Dated logs for every batch in `development/log/2026-07-07-*.md`.
