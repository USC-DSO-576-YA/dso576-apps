# DSO-576 Consolidation Plan — three apps become one

> **IMPLEMENTED 2026-07-06/07** — see `development/log/2026-07-06-*.md`.
> **PARTLY SUPERSEDED:** per-student weekly provisioning (§6a,
> `provision_week.py`) was deleted — distribution is ONE shared clone repo per
> week. The roster toolchain named below (`import_roster.py`,
> `enrich_mcq_explanations.py`, `mint_accounts.py`) no longer exists: this repo
> handles no identities (2026-08-17). Current truth is `docs/`.

**Original status (historical): v5 FINAL — implementer-review fixes applied (migration re-sequenced,
signup seam + anti-takeover rule, calendar shape fix, secrets preservation, CI
story, stack pinned, rate limiting, edge states). All open items resolved —
weekly provisioning = BOTH (button + script, §6a). Awaiting Peng's go to build.**
Date: 2026-07-06. Target: **https://dso-576.vercel.app** with `/quiz`, `/class`,
`/hw`, `/calendar`, `/me`, `/setup`, `/help`, `/admin`. Term starts 2026-08-24.

---

## 1. Context — why, and why now

The three apps (setup, practice quiz, in-class) sit on three `*.vercel.app`
domains. Browsers won't share login cookies across them, so ~a third of the code
exists only to fight that: SSO hand-off tokens, `/sso` receivers, silent sign-in
bounces, secret app-to-app HTTP calls, seven hand-copied files. One domain
deletes all of it: one cookie, plain function calls. Everything today is
prototype/demo with no real users — we rebuild cleanly in this repo and **delete
the old apps as we go**. No compatibility window, no redirects.

**Verified live before planning (2026-07-06):** Supabase (16 tables, RLS all-on,
test data only) · OpenRouter (exact prod model list) · GitHub PAT (admin on both
orgs; template repo OK) · Vercel CLI (`dso-576` name free) · prod admin
login/roster/ZIP/CSV · `export_core.py`→`import_core.py --dry-run` round-trip ·
baseline tests green (94 + 78). `ANTHROPIC_API_KEY` empty (only an optional
offline script wants it; the app uses OpenRouter).

**Adversarial implementer review (2026-07-06)** verified the plan's technical
claims against the real code (attempts survive quiz advances → /me history is
buildable; `cw_repos.kind`-as-prefix is right; `check_rls.py` auto-covers new
tables; scripts+data move is genuinely zero-code) and its fixes are folded in
throughout, marked **[R]**.

---

## 2. Three-paragraph primer (skip if familiar)

**Vercel** hosts the app. A "project" = one deployed app: URL, secrets
(environment variables), crons (timed calls to app URLs). `vercel` → preview
URL; `vercel --prod` → live. Project `dso-576` gets `dso-576.vercel.app` free.

**Next.js** (TypeScript): under `src/app/`, a folder = a URL —
`src/app/quiz/page.tsx` is `/quiz`; `…/api/quiz/commit/route.ts` is a JSON
endpoint. Server code can read the DB (students never see it); client code runs
in the browser (timers, autosave). One `layout.tsx` = the top bar everywhere.

**Supabase** = hosted Postgres. The app uses a service-role key; every table is
otherwise locked (RLS deny-all), so the only paths to data are our server code
or your direct `DATABASE_URL` (psql / Python). Kept as-is.

---

## 3. The product

### URLs (short — students type these)
| URL | What | Access |
|---|---|---|
| `/` | Landing: hero + sign-in / status cards when signed in (live class question promotes itself). Signed-in admin additionally sees an "Admin console" card **[R]** | public |
| `/quiz` | Practice quiz | login |
| `/class` | In-class live question (no QR overlay) | login |
| `/hw` | **NEW** — this week's checklist: repo to clone (`03-<uscusername>`) **with a link to their repo on GitHub** (new tab, from `cw_repos.repo_url`), how to push, all due items. Links to `/calendar` at top. (`/homework` = alias) | login |
| `/calendar` | **NEW** — own section's calendar: Unit · Session · Date · Quiz & What's Due, as a clean HTML table styled for phone, tablet, and desktop (unit rows visually grouped like the syllabus PDF's merged cells; current week highlighted; on narrow phones the table degrades gracefully — no horizontal page scroll) | login |
| `/me` | **NEW** — student homepage: profile, check-ins, full history of past quizzes / in-class work, and a **Repos section** (every provisioned repo, GitHub links) | login |
| `/setup`, `/setup/[os]` | Laptop-setup pathway + account creation (finishing signup logs you in) | public |
| `/help` | ONE support page: setup/IT FAQ + Glossary tab + "screenshot & email instructor" | public |
| `/admin` … | Instructor console, default tab = Live Class | instructors |

Custom 404 page + favicon/brand assets ported from course_website **[R]**.

### Sign-in: one URL, one card, two buttons
Every gated page shows the same inline card (URL never changes):
- **[I have an access code]** → enter code → the page loads.
- **[I'm new — get my access code]** → 2-minute phone-friendly form: name, USC
  email, section, **GitHub username (required; format-checked only — existence
  verified at provisioning time [R]; "create one at github.com" helper)** →
  code shown in full once → signed in → the page they wanted loads.
- Wrong input guides: unknown code / unknown email+GitHub → "No account found —
  get set up here →" (pre-lock).

**The signup seam [R — closes a real takeover hole]:**
- ONE core function behind `POST /api/auth/signup` (create student + mint code +
  set session cookie). The inline card calls exactly that. The `/setup`
  completion step calls the same function **and then** triggers week-1
  provisioning (`/api/setup/provision`) — that's the only difference.
- **Signup with an already-registered email is REJECTED** ("That email already
  has an account — sign in with your access code, or email + GitHub username").
  The legacy silently-relink-GitHub-on-re-signup behavior is **deleted** — it
  enabled account takeover (attacker submits victim's email + own GitHub, then
  "recovers" with that pair). **GitHub username changes are admin-only** (roster
  editor) — decided with Peng.
- Both `/api/auth/login` and `/api/auth/signup` are **rate-limited** (port
  in-class `ratelimit.ts`) with uniform error responses — 8-char codes must not
  be brute-forceable and email existence must not be probeable beyond the
  designed guidance **[R]**.

**Two-phase rules (anti-impersonation):**
- **Phase 1 (section `enrollment_open = true`):** self-signup allowed; lost code
  → sign in with **USC email + GitHub username** (exact-match, normalized).
- **Phase 2 (roster locked):** no self-signup; you email codes
  (`export_students.py`). **Email+GitHub sign-in stops working** — responds
  "Rosters are final — check your email for your access code, or ask your
  instructor." Code-only from then on. Admin can always reveal/re-mint.

Session: one signed cookie `dso_session` (`{access_code_id}`, HMAC,
`SESSION_SECRET`, ~120d, `httpOnly`, `SameSite=Lax` — that's the accepted CSRF
posture, same as today [R]). Admin: `dso_admin` (`{scope}`), env mapping
unchanged. Login implies section.

### Top bar
Signed in: `[● USC DSO 576]  Quiz · Class · HW · Setup ···· Logged in as pengshi@usc.edu ▾`
Menu: name + section · link to **/me** · **"Access code: ••••••••" [Show]
[Copy]** (labeled + tooltip; raw code fetched on click via `GET /api/auth/my-code`
[R], never stored in the browser) · Sign out. `CodeSync`/localStorage profile
caching die — the session cookie replaces them **[R]**. Mobile: two rows, 44px.

**Deleted forever:** `/sso` + `/admin/sso`, hand-off tokens, sso-offer bounces,
`resolve-code`/`ensure-code`/`code-by-id` HTTP endpoints, the `COURSE_APPS` nav
(2 `courseApps.ts` files + the literal inlined in course_website
`content/site.ts` [R]), `copySync.test.ts`, `INTERNAL_API_SECRET`,
`QUIZ_APP_URL`, localStorage code caches, QR overlay, signup-relink.

---

## 4. Code architecture

**Stack pinned [R]: Next.js 15.5.x + React 19 + TypeScript strict + vitest —
same as the existing apps; carry over the quiz app's tsconfig/vitest setup.**
(Do NOT scaffold on Next 16 — different caching model than the ported code.)

### Repo layout
```
dso576-apps/
├── web/                  ← THE app (Vercel project dso-576)
│   └── src/
│       ├── app/          # /, /quiz, /class, /hw, /calendar, /me, /setup, /help, /admin/*, /api/*
│       ├── components/   # shared/ quiz/ class/ hw/ me/ setup/ admin/
│       ├── content/      # setup copy (stages, help, glossary)
│       ├── styles/       # tokens → base → chrome → components → per-area css
│       └── lib/          # layers below
├── db/                   # ONE canonical schema.sql (merged in phase 1 [R]) + migrations/
├── data/                 # quiz-NN.json, mcqs-*.json, instructors.json, sections.json,
│                         #   quiz_schedule.csv, calendar.csv (NEW)
├── scripts/              # Python pipeline — AUDITED + REFACTORED (§5c)
├── docs/                 # documentation home (§8)
└── development/          # plans + dated logs: development/log/YYYY-MM-DD-<topic>.md
```
Old app folders deleted as areas finish; old Vercel projects deleted at cutover.
`course_website/onboarding-template/` is deleted with its folder — the GitHub
template repo is the canonical source **[R]**.

### Layers in `web/src/lib/` (enforced by a unit test)
```
db.ts, http.ts, auth/            ← foundations
core/                            ← identity, sections, students, codes, maskCode, github, ratelimit
quiz/  class/  setup/  hw/  me/  ← feature areas; import core, NEVER each other
src/app/** routes                ← thin
```

### Key interfaces (the seams)
```ts
// auth/session.ts
interface StudentSession { access_code_id: string }
interface AdminSession   { scope: "all" | "ps" | "ya" }
async function requireStudent(req): Promise<StudentIdentity>   // cookie→DB or 401
function requireAdmin(req): AdminSession                       // or 401

// core/identity.ts
interface StudentIdentity {
  access_code_id: string; student_id: string; name: string;
  email: string | null; section_id: string | null;
  active_module_id: string | null;            // section's current quiz (debug pin wins)
}
async function signupStudent(input): Promise<StudentIdentity>  // THE one signup fn (rejects existing email)
async function resolveStudentByCode(code): Promise<StudentIdentity | null>
async function resolveStudentByEmailGithub(email, github): Promise<StudentIdentity | null>
//   phase-1 only: distinct "roster_locked" result once section enrollment_open = false
async function getCodeById(accessCodeId): Promise<string | null>
async function ensurePersonalCode(studentId): Promise<string>
// usc username for repo names = uscId() ported from course_website/lib/github.ts:48
//   (lowercased email local part, non-alphanumerics collapsed to '-'; debug students
//   with NULL email are non-provisionable) [R]

// quiz/attempt.ts (ported as-is, proven)
async function ensureAttempt(studentId, mod): Promise<AttemptRow>
async function saveDraft(attempt, questionId, body): Promise<UpsertResult>
async function commitItem(attempt, questionId): Promise<CommitResult>   // reveal, never rubric
async function evaluateItem(attemptId, questionId): Promise<void>       // OpenRouter + eval_cache
async function listPastAttempts(studentId): Promise<PastAttempt[]>      // powers /me history
//   attempts are unique(student_id, module_id), never deleted → history survives
//   quiz advances. Caveats [R]: an attempt exists only if the student opened that
//   quiz; displayed content joins live `questions`, so later revisions change how
//   old history renders. Accepted.

// class/sessions.ts (ported; submissions keyed on student_id)
async function openSession(question, minutes, now, sectionId): Promise<SessionRow>
async function closeOpenSession(now, sectionId): Promise<SessionRow | null>
async function getLiveSession(now, sectionId): Promise<SessionRow | null>
async function upsertSubmission(input): Promise<SubmissionRow>

// hw/homework.ts (NEW) — PER SECTION
interface HomeworkWeek {
  section_id: string; quiz_number: number;   // active week = section's current quiz
  repo_prefix: string;                        // "01-onboarding", "02", "03"…
  repo_name: string;                          // `${prefix}-${uscUsername}` for THIS student
  repo_url: string | null;                    // GitHub link (from cw_repos; null until provisioned)
  template_repo: string | null;               // null = manual/CLI week
  instructions_md: string;
  due_items: string[];
}
async function getHomeworkForStudent(identity): Promise<HomeworkWeek | null>
async function ensureDefaultWeeks(sectionId): Promise<void>   // [R] idempotent init: rows for
//   quizzes 1–13 (week 1 prefix "01-onboarding", else zero-padded number, default
//   instructions, due_items ["Practice Quiz N"]) — created on first admin visit /
//   first read; NO CSV seed for hw_weeks (UI-owned data)
async function upsertHomeworkWeek(scope, sectionId, quizNumber, patch): Promise<void>
async function copyHomeworkWeek(scope, fromSection, toSections, quizNumber): Promise<void>
async function provisionSectionWeek(scope, sectionId, quizNumber): Promise<BatchResult>
//   idempotent per student (skips existing cw_repos row); status per student:
//   pending/invited/error (existing enum) + skipped in the UI report [R]

// hw/calendar.ts (NEW) — PER SECTION  [R — shape fixed to hold the real syllabus data]
interface CalendarRow {
  sort_order: number;            // PK part — NOT session number (syllabus has "—" and "Final" rows)
  session_label: string;         // "1" … "26", "—" (no class), "Final"
  date_text: string;             // "Mon 8/24", "Dec 9–16" (display string; year-less in source)
  unit: string; note: string;    // "Unit II: Decompose & Write", "Quiz 3 · Project: Vision due"
}
async function getCalendarForSection(sectionId): Promise<CalendarRow[]>

// me/profile.ts (NEW)
interface StudentProfile { preferred_name; background; interests; goals; anything_else; updated_at }
// anything_else = "Anything else you'd like your instructor to know?"; NO questions field (email instead)
type CheckinStatus = "going_well" | "getting_by" | "struggling";
interface Checkin { status: CheckinStatus; message?: string; created_at: string }
// interesting/confusing is NOT here — that's the end-of-session REFLECTION, an existing
// in-class question (Peng runs it every session; Yeganeh may or may not); answers live
// in icw_submissions and appear in the dossier with other in-class work.
async function getProfile / upsertProfile / addCheckin
async function latestCheckins(scope): Promise<CheckinFeedRow[]>   // admin feed
async function getStudentDossier(scope, studentId): Promise<Dossier>
```

### API routes (namespaced)
- `POST /api/auth/signup` **[R]**, `POST/DELETE /api/auth/login`
  (`{code}` | `{email, github_username}`), `GET /api/auth/me`,
  `GET /api/auth/my-code` **[R]**, `POST /api/auth/admin/login|logout`
- `GET /api/sections`
- `/api/quiz/attempt|response|commit|evaluation|download` + `GET /api/quiz/history`
- `/api/class/live|submit|my-submission` + `GET /api/class/history`
- `GET /api/hw`, `GET /api/calendar`
- `GET/PATCH /api/me/profile`, `POST /api/me/checkin`
- `/api/setup/provision`
- `/api/admin/roster/*` (per-section re-runnable CSV import; participation data;
  **GitHub username edits happen here — admin-only**), `/api/admin/quiz/*`,
  `/api/admin/class/*`, `/api/admin/hw/*`, `GET /api/admin/student/:id` (dossier),
  `POST /api/admin/enrollment` (the lock toggle)
- `/api/cron/advance-sections` — the ONLY cron (provisioning is on-demand, §6a)
- `POST /api/admin/hw/provision` — the "Provision week NN" button (§6a)

Auth guards per-route (`requireStudent`/`requireAdmin` first line) + page gates.

---

## 5. Data

Same Supabase project + keys. 16 existing tables + 4 new. RLS deny-all on every
table **including the new four — `enable row level security` in the same
migration transaction** [R]. `check_rls.py` auto-covers them.

### 5a. Existing tables
**Core:** `instructors`, `sections` (label, meeting days/time, `enrollment_open`
= the roster lock, `current_module_id` = active quiz AND active homework week),
`students`, `access_codes`.
**Quiz (unchanged):** `modules`, `questions`, `attempts`, `attempt_items`,
`eval_cache`, `quiz_schedule`, `quiz_change_log`, `cron_health`.
**Question-revision rule [R]:** revise in place **under the same `source` id**
in the JSON (upsert key is `(module_id, source)`; never add a prune step —
`attempt_items` cascade-delete from `questions`). A renamed source = a new
question; the old one stays in the pool. After revising MCQs, re-run
`enrich_mcq_explanations.py` (KEPT — see §5c) to fill per-choice explanations.
**In-class:** `icw_questions` unchanged; `icw_sessions` gains FK
`section_id → sections`; `icw_submissions` **rebuilt** (drop+recreate; loses 2
test rows, accepted): `(id, session_id FK, student_id FK→students, responses
jsonb, submitted_at, updated_at, created_at, UNIQUE(session_id, student_id))`.
The two added FKs [R]: `icw_sessions.section_id→sections` and
`quiz_schedule.instructor_id→instructors`. Instructor grading filter: submission
→ session → section → `instructor_id`.
**Provisioning:** `cw_repos` — `kind` = repo prefix; `unique(student_id, kind)`.

### 5b. New tables
| Table | Key | Columns | Notes |
|---|---|---|---|
| `hw_weeks` | `(section_id, quiz_number)` | `repo_prefix`, `template_repo` (nullable), `instructions_md`, `due_items jsonb`, `updated_at` | Per-section independence (Yeganeh ↔ Peng; Mon/Wed ↔ Tue/Thu). **UI-owned**: rows auto-created with defaults by `ensureDefaultWeeks` [R], edited only in the admin UI (copy-to-my-other-sections). Rows exist even for manual/CLI weeks so `/hw` names the repo |
| `calendar_sessions` | **`(section_id, sort_order)`** [R] | `session_label text` ("1"/"—"/"Final"), `date_text`, `unit`, `note` | Seeded from `build_syllabi.py` SECTIONS via **`data/calendar.csv`** with exactly these columns: `section_id, sort_order, session_label, date_text, unit, note` [R]. Seeder expands the Mon/Wed rows to Yeganeh's three section_ids. **Per-section forever** (sections can diverge — Peng); edits via CSV → sync |
| `student_profiles` | `student_id` (1:1) | `preferred_name`, `background`, `interests`, `goals`, `anything_else`, `updated_at` | `/me` + dossier. Student + instructors only. No questions field, no photos |
| `student_checkins` | `(id, student_id, created_at)` | `status` (`going_well`/`getting_by`/`struggling`), `message` | Timestamped history. Nudged after the homework set completes (committed count reaches the module's `required_count` [R]) and on `/hw` when last check-in > 7 days |

### 5c. Python pipeline — audited, not moved blindly
Verdicts recorded in the audit log; expected outcome:
- **Keep (refactor to one CLI style, docstrings, `--help`):** `db.py`,
  `seed_questions.py`, `seed_core.py`, `import_core.py`, `export_core.py`
  (both extended to cover `calendar.csv`), `import_roster.py` (explicit
  per-section scope, re-runnable), `export_students.py`, `export_grades.py`,
  `pull_responses.py` (**extended with participation counts — replaces the
  separately-planned export_participation.py** [R]), `check_rls.py`,
  `seed_debug_codes.py`, **`enrich_mcq_explanations.py` (KEEP — it fills
  `choice_explanations`, which `seed_questions.py` does not write; needed every
  time Peng revises MCQs)** [R], `answered.py` + `parsers.py` +
  `test_answered.py` (lib + tests for the keepers) [R].
- **Delete:** `seed_roster.py` (superseded), `grade_and_email.py` +
  `email_template.md` (email path dropped), `skills-lock.json` if orphaned [R],
  stray `out/`, `__pycache__`, `.venv`, committed build artifacts.
- Contract unchanged: direct Postgres via `DATABASE_URL`; `data/` = source of
  truth for quiz content / core config / calendar. `hw_weeks` is the deliberate
  exception (UI-owned).

### 5d. Edge states [R]
- `/hw`: section `current_module_id` NULL or no `hw_weeks` row → "No homework
  posted yet" + calendar link. Student without GitHub/cw_repos row → expected
  repo name shown unlinked + "repo not yet created" note. Debug section: rows
  exist like any section; provisioning skipped (no instructor → no org).
- `/calendar` for debug section: empty state "No calendar for this section."
- `/me` for a debug student (NULL email): name shown in place of email; history
  works; provisioning/repos section shows the non-provisionable note.

---

## 6. Admin console

Tabs: **Live Class (default) · Questions · Quizzes · Homework · Roster · Overview**.

| Task | Path |
|---|---|
| Open a question live | Land on Live Class → section → question → Open N min; monitor + tally + extend/close |
| Yesterday's participation + CSV | Live Class → Sessions table → CSV; non-submitters listed |
| **Sort by least participation** | Roster: **two plain sortable columns** [decided]: *In-class* = submissions ÷ sessions held for their section (whole term); *Quiz* = committed items on the current quiz. No composite score; formula documented in ANALYTICS.md. Chips: Missing repo · Missing GitHub · Off-roster · No code · Low participation · Struggling |
| **See who's struggling** | Roster **Check-in column** (latest status dot + age, 🔴 sorts to top); Overview **check-ins feed** (who/status/message/when, struggling highlighted); full history in dossier |
| Office-hours dossier | Student name → profile, check-in history, latest quiz answers + AI feedback, in-class responses (incl. end-of-session reflections), repos, participation |
| Edit in-class questions | Questions → bank, live preview, JSON import/export |
| Advance/verify quizzes | Quizzes → Current vs *Schedule says* (⚠ divergence); Set overrides; homework week follows automatically |
| Homework weeks | Homework tab → section → week grid (prefix, template, instructions, due items — UI-edited, defaults pre-filled) → Copy to my other sections → provisioning per §6a |
| Roster upkeep | Add student (+code), inline edit (**incl. GitHub username — admin-only change path**), Reveal/Copy/Re-mint, per-section re-runnable CSV import + export, **enrollment lock toggle** |

Scope unchanged: `ps`/`ya` own sections, `admin` all.

### 6a. DECIDED — weekly repo provisioning: BOTH (button primary, script power path)
- **In-app button (normal path):** Homework tab → per-section **"Provision week
  NN"** (uses that week's `template_repo` set in the grid). Idempotent — skips
  students who already have the week's repo; per-student status
  (pending/invited/error/skipped); re-click covers stragglers. This keeps
  Yeganeh fully self-sufficient (no terminal, no secrets on her machine).
- **Offline script (power path):** `scripts/provision_week.py --section X
  --week NN --template ORG/REPO` — for complex cases (randomized per-student
  datasets, bespoke repos) that stay outside the app by design. Writes the SAME
  `cw_repos` rows (kind = prefix), so `/hw` and `/me` link the repos identically
  regardless of which path created them.
- **The daily provision cron is DELETED.** Week-1 repos are provisioned
  per-student at setup signup; weekly repos are provisioned on demand by button
  or script. Nothing needs a schedule.

---

## 7. Design system

Inter (body) + Fraunces (headings), written 6-step type scale (reading 17px/1.6,
inputs ≥16px). USC palette byte-for-byte in `tokens.css`; gold never text-on-
white. Light theme only; cardinal `theme-color`; favicon. Plain global CSS in
ordered prefixed files (~3,100 duplicated lines → ~1,900). Accessibility: focus
rings (gold-on-cardinal), reduced-motion, 44px targets, SR announcements,
skip-to-content. Custom 404.

---

## 8. Documentation (first-class deliverable)

```
docs/
├── OVERVIEW.md       # ENTRY POINT + routing table: "changing X? → edit code at Y,
│                     #   tests at Z, doc W" — one row per kind of change
├── ARCHITECTURE.md   # layers, auth, route map, invariants
├── DATA_MODEL.md     # every table, who writes it, two-phase login rules
├── OPERATIONS.md     # weekly runbook: live question, advance/verify quiz, homework,
│                     #   provisioning, roster import, lock section, email codes, deploy, crons
├── EXTENDING.md      # add/revise a quiz, add a section/instructor, add a page
└── ANALYTICS.md      # participation formulas + queries/exports for offline (LLM) analysis
```
**Keeping future agents honest:** root `CLAUDE.md` = the auto-loaded agent
contract — repo map, pointer to `docs/OVERVIEW.md`, and the definition-of-done:
(1) read the relevant doc before editing an area; (2) behavior change ⇒ tests in
the same change; (3) schema change ⇒ migration + DATA_MODEL.md + `check_rls.py`;
(4) professor-facing change ⇒ OPERATIONS.md; (5) `npm test` + `npm run build`
green; (6) dated log `development/log/YYYY-MM-DD-<topic>.md`; (7) runtime change
⇒ verify end-to-end. Enforcement: CI on every push, the layer-boundary test,
the RLS guard, docs riding the same commits as code. `README.md` = human map.
`development/` = plans + dated logs only (history, separate from docs).

---

## 9. Deployment & env

Project **`dso-576`** via `vercel link` from `web/`; `vercel` preview /
`vercel --prod`. Crons: 7× `advance-sections` only (provisioning is on-demand,
§6a — the old daily provision cron is deleted). **Verify the per-project cron
quota at deploy; fallback: advance-sections collapses to 2–3 daily slots
(idempotent, date-driven) [R].**

Env (one project): `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`SESSION_SECRET`, `ADMIN_PASSWORD[_PS|_YA]`, `OPENROUTER_API_KEY`, `CRON_SECRET`,
`GITHUB_PROVISION_TOKEN` (= current `GITHUB_PAT` value),
`GITHUB_TEMPLATE_REPO=USC-DSO-576-PS/01-onboarding-template` (week-1 default;
weekly templates live in `hw_weeks`) [R], `GITHUB_REPO_OWNER=USC-DSO-576-PS`
(fallback org only — real org comes from `instructors.github_org`) [R].
**Dead:** `INTERNAL_API_SECRET`, `QUIZ_APP_URL`, `GITHUB_REPO_PREFIX` [R].
`.env.example` at repo root, rewritten with the real variable set (current one
has stale org/template values) [R].

---

## 10. Execution plan (each phase ends green + a dated log entry)

**"Green" = the new `web/` suite + build passes.** Old-app suites are retired
per-phase: the first sibling-folder deletion also deletes the old quiz app's
`copySync.test.ts` (it reads sibling files) and removes that app's CI matrix
entry [R]. Phase 1 rewrites `.github/workflows/ci.yml` accordingly.

**DB changes run at the START of the phase that needs them** [R] (test data
only; Peng pre-approved destructive steps). `202610_consolidation.sql` is
maintained as the cumulative record of all pieces; every new table gets RLS
enabled in the same transaction.

1. **Preserve + restructure + scaffold**: **copy `practice_quiz_demo/.env` →
   repo-root `.env` + `web/.env.local` FIRST (only copy of prod secrets —
   gitignored, unrecoverable from git) [R]**; move `scripts/` + `data/` + `db/`
   to top level; write the merged canonical `db/schema.sql` [R]; scripts audit
   (verdicts logged); rewrite CI; scaffold `web/` (pinned stack) — db/http/auth,
   `/api/auth/*` (signup + both login methods + phase-2 lock + rate limit),
   sign-in card, top bar, tokens/base CSS; unit tests (cookie round-trip,
   tamper/expiry, full masking, email+GitHub matching incl. roster-locked,
   signup-rejects-existing-email, layer guard).
2. **Quiz area** (94-test safety net) → `/quiz`, APIs, cron, `listPastAttempts`.
3. **Class area** — *first: apply icw rebuild migration piece* → `/class`, APIs
   (instructor filter in exports). Delete old in-class folder (+copySync, CI entry).
4. **Setup area** + week-1 provisioning + `/`, merged `/help`. Delete old setup folder.
5. **Homework + Calendar** — *first: apply hw_weeks + calendar_sessions pieces*
   → `ensureDefaultWeeks`, `/hw`, `/calendar`, admin Homework tab, calendar
   seed (`data/calendar.csv` from build_syllabi SECTIONS), §6a mechanism.
6. **/me + dossier** — *first: apply profiles + checkins pieces* → `/me`, admin
   student page, check-in nudges + feed, post-setup profile prompt.
7. **Admin console** (six tabs, Live Class default, participation columns) +
   CSS merge + landing + 404. Delete old quiz folder.
8. **Docs**: `docs/` (six files incl. OVERVIEW), README, new root CLAUDE.md
   (agent contract), `.env.example`.
9. **Review gate**: three parallel review agents — functionality, architecture,
   UI/UX — plus `/code-review`; reviewers diff behavior against git history
   (old folders already deleted) [R]; fix findings; suite + build green.
10. **DB finalization**: `check_rls.py` + test-data reset (with Peng's
    confirmation; keep instructors/sections/quizzes/questions/schedule/debug
    students/eval_cache).
11. **Deploy**: preview → Chrome end-to-end (signup → provision → quiz w/ real
    LLM feedback → live class → hw/calendar/me → all admin tabs, both scopes;
    phase-2 lock behavior) → `vercel --prod` → curl smoke list → **delete the
    three old Vercel projects + stale `dso576-apps`**.

Rollback: old code in git history; destructive DB steps have a prepared
down-migration and run pre-term against test data only.

---

## 11. Decision record

Locked by feedback: no back-compat/redirects · no QR · one `/help` (glossary
tab) · labeled masked code + tooltip · dated dev logs · `/hw` (alias
`/homework`) · homework per-section, UI-edited, defaults pre-filled · homework
week = quiz number · admin default tab = Live Class · sortable participation +
dossier + offline-analysis exports · scripts audited · two-phase login ·
docs/ separated from logs · repo links on /hw and /me.

Decided with Peng 2026-07-06: inline sign-in gate · recovery = USC email +
GitHub username · GitHub required at signup · `/me` · no photos · check-ins =
status (Going well / Getting by / Struggling) + optional note, nudged, admin
feed + roster column + dossier · profile has `anything_else` catch-all, NO
questions field · interesting/confusing = in-class reflection question, not a
check-in · **calendar per-section, edited via CSV → sync** · **GitHub username
changes admin-only** · **participation = two plain whole-term columns**.

From implementer review 2026-07-06 [R]: signup = one core function, rejects
existing emails (relink deleted — takeover fix) · migration pieces run at
phase start · calendar keyed (section_id, sort_order) with session_label ·
secrets preserved in phase 1 · CI rewritten phase 1, old suites retired
per-phase · `enrich_mcq_explanations.py` kept; revise questions under the same
source id · stack pinned Next 15.5.x · rate-limited auth endpoints ·
SameSite=Lax posture · `GET /api/auth/my-code` · hw_weeks initialized in code,
not CSV · edge states specified (§5d) · provision cron dropped pending §6a.

Decided with Peng 2026-07-06 (final): **weekly provisioning = BOTH** — in-app
per-section button as the normal path (Yeganeh self-sufficient) + offline
`provision_week.py` as the power path (randomized datasets etc.), writing the
same `cw_repos` rows; **provision cron deleted**.

Defaults standing: test-data reset before term · table prefixes kept · light
theme · Inter + Fraunces.

---

## 12. Implementation bootstrap — session-specific facts (read after /clear)

**Approval: Peng approved this plan in full (2026-07-06). Do not re-ask.
Execute phases 1→11.** Remaining confirm-gates: the phase-10 test-data reset,
and anything destructive NOT already in this plan. Deploys go through the
Vercel CLI (already authenticated); Peng expects ship-fully: build → test →
deploy → verify in Chrome → push. Peng's raw feedback that shaped v2–v4 is in
`development/shared/CONSOLIDATION_PLAN-feedback.txt`.

### Secrets & env (verified working 2026-07-06)
- **The ONLY local copy of all secrets: `practice_quiz_demo/.env`** (gitignored;
  phase 1 copies it to repo-root `.env` + `web/.env.local` BEFORE anything else).
  Vars present: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  `SESSION_SECRET`, `ADMIN_PASSWORD`, `ADMIN_PASSWORD_PS`, `ADMIN_PASSWORD_YA`,
  `DATABASE_URL` (Supabase session pooler, psql-able), `OPENROUTER_API_KEY`,
  `CRON_SECRET`, `GITHUB_PAT` (→ becomes `GITHUB_PROVISION_TOKEN`),
  `ANTHROPIC_API_KEY` (EMPTY — fine, unused by web).
  Per-app `.env.local` files also exist in each old app dir (subsets).
- Live-verified: psql via `DATABASE_URL` · Supabase REST 200 · OpenRouter
  completion with models `["qwen/qwen3.7-plus","z-ai/glm-5.2","google/gemini-3.1-flash-lite"]`
  (served qwen3.7-plus; app sends `reasoning:{enabled:false}`, temp 0) · GitHub
  PAT = user `pengshi-usc`, scopes `admin:org, admin:repo_hook, delete_repo,
  repo, workflow`, **admin** member of orgs `USC-DSO-576-PS` and `USC-DSO-576-YA`;
  template `USC-DSO-576-PS/01-onboarding-template` (public, is_template=true).

### Vercel (CLI logged in as pengshi-usc, team `peng-shi-s-projects`)
- Existing projects: `dso576-setup`, `dso576-practice-quiz`,
  `dso576-in-class-work` (the three to delete at cutover), `dso576-apps`
  (STALE — delete; note the REPO-ROOT `.vercel/` folder links to it, remove
  that too), `quiz-project` (unrelated — DO NOT touch).
- `dso-576.vercel.app` returned 404 on 2026-07-06 → name available. Each old
  app dir has its own `.vercel/project.json`.
- CLI is v54.9.1 (outdated; upgrading is fine but not required).

### Database facts (live prod, shared by old + new during build)
- 16 tables + `export_responses` view, RLS enabled on ALL (verified rls_off=0).
- Instructors: `ps` (Peng Shi), `ya` (Yeganeh Ali Mohammadi — note spelling).
- Sections: `mon_wed` (ps, Mon/Wed 12:30), `tue_thu` (ps, Tue/Thu 9:30),
  `ya_a` (11:00), `ya_b` (12:30), `ya_c` (14:00) (all ya, Mon/Wed), `debug`
  (instructor_id NULL, is_real=false — keep its students at reset).
- Test data (2026-07-06): 26 students, 25 codes, 7 attempts, 15 icw_sessions,
  2 icw_submissions, 3 cw_repos, 39 quiz_schedule rows, 13 modules.
- Admin login mapping: username `admin` (or blank) + `ADMIN_PASSWORD` → scope
  `all`; `ps` + `ADMIN_PASSWORD_PS` → `ps`; `ya` + `ADMIN_PASSWORD_YA` → `ya`.

### Baseline (must stay reproducible until each suite retires)
- Node v24.15.0, npm 11.16.0. All apps Next `^15.5.19`, React 19.1.0, TS ^5.6.2,
  supabase-js (quiz/icw ^2.45.4, setup ^2.108.2 — pin new app to ^2.108.x and
  re-run ported suites), vitest ^2.1.2.
- `cd practice_quiz_demo/web && npx vitest run` → 94 pass / 1 skip.
- `cd in_class_work_app/web && npx vitest run` → 78 pass. Setup: build-only.
- CI: `.github/workflows/ci.yml` — 3-app matrix on Node 20 (phase 1 rewrites).
- Python: `uv` 0.11.18; scripts run `cd scripts && uv run python <script>`;
  `db.py` loads `scripts/.env` then repo-root `.env`.

### Port map — where the proven source lives (before deletion)
- **Quiz** `practice_quiz_demo/web/src/`: components `StudentApp.tsx` (1071 ln,
  entry/SSO parts die), `AdminApp.tsx` (731 ln), `CourseNav.tsx` (reference for
  TopBar), `PromptView`, `CodeAnswer`, `InputsBox`; lib `attempt.ts` (identity
  resolution → core/identity + quiz engine), `selection.ts`, `strip.ts`
  (NEVER_CLIENT=rubric + assertNoNeverClient), `llm.ts`, `download.ts`,
  `admin.ts`, `sections.ts` (loadRealSections + scope → core/sections),
  `schedule-db.ts`, `cookies.ts` (sign/verify/safeEqual — KEEP; handoff halves
  lines ~72–127 DIE), `auth.ts`, `codes.ts`, `quizzes.ts`, `answered.ts`,
  `maskCode.ts` (change to full mask), `supabase.ts` (→db.ts), `http.ts`
  (json/errorJson/guard); data `llm-config.ts` (port verbatim),
  `generate-more-prompt.ts`; api routes under `app/api/**`; all `*.test.ts`
  suites port except `copySync.test.ts` + `sso.test.ts`.
- **In-class** `in_class_work_app/web/src/`: components `StudentLive.tsx`
  (anon gate + SSO die), `AdminLive.tsx` (QR overlay dies), `QuestionManager`,
  `QuestionField`, `SaveIndicator`; lib `live.ts` (server-authoritative
  liveness, tested), `sessions.ts`, `questions.ts`, `csv.ts` (export gains
  section/instructor cols), `adminScope.ts` (merge into core/sections),
  `ratelimit.ts` (→ core, applied to auth endpoints), `strip.ts`
  (correct_choice + assertNoInstructorFields), `quizClient.ts` (DIES — calls
  become core imports); data `questions.seed.json` (keep — bank import).
- **Setup** `course_website/`: components `Pathway`, `Chrome`, `AccountLink`
  (relink behavior DIES per §3), `OnboardingComplete` (openWithSso dies →
  plain links), `AdminApp` (base of Roster tab), `CodeSync` (DIES);
  lib `github.ts` (incl. `uscId()` line ~48, `GH_RE` in validate.ts),
  `provision.ts` (findSection-over-HTTP → core/sections), `adminRoster.ts`
  (cross-area participation reads — sanctioned), `students.ts`, `validate.ts`,
  `codes.ts`, `sections.ts` (DIES); content `site.ts` (COURSE_APPS literal
  dies; REPO_URL etc. keep), `stages.ts` (543 ln), `help.ts`, `glossary.ts`;
  `db/schema.sql`; `onboarding-template/` (delete — GitHub repo is canonical);
  `vercel.json` (old provision cron — do not carry; cron deleted per §6a).
- **Calendar seed source** (SEPARATE repo, read-only):
  `/home/pengshi/fast_data/dso576/development/course_contents/syllabus/tools/build_syllabi.py`
  — `SECTIONS` dict ~line 609 (16314 Mon/Wed, 16313 Tue/Thu), rows =
  `(session#|"—"|"Final", "Mon 8/24", unit-keyword, note)`; unit display labels
  map ~line 306 ("Envision"→"Unit I: Envision & Read", etc.). Yeganeh's three
  sections copy the 16314 (Mon/Wed) rows.

### Docs/logs housekeeping in scope
- Retire at end: `SHARED.md` (rewrite for one-app world), the three per-app
  `CLAUDE.md`s (superseded by new root CLAUDE.md), old `development/<app>/`
  BACKLOG/PROGRESS files (final pointer entry each; new logs =
  `development/log/YYYY-MM-DD-<topic>.md`). `development/shared/MIGRATION_PLAN.md`
  is historical — leave as history.
- Update the auto-memory (`~/.claude/projects/.../memory/`) when the build
  completes so future sessions know the one-app world is live.
