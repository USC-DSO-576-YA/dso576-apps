# DSO-576 App — Overview (start here)

One Next.js app serves everything for **DSO-576 "Python and Agentic Coding for
Business Analytics"** on a single domain (**https://dso576.vercel.app**),
so one session cookie covers every page. It replaced three separate apps
(setup site, practice quiz, in-class tool) in the 2026-07 consolidation
(`development/shared/CONSOLIDATION_PLAN.md`); the old code lives only in git
history.

The app is **fully pseudonymous** (the 2026-07 FERPA de-identification cutover,
`development/shared/FERPA_DEIDENT_PLAN.md` — the decision record): an account is
a random public **handle** (`S-` + 6) plus a secret **access code**, minted
offline as anonymous handle+code pairs, N per section
(`scripts/provision_codes.py`); the DB stores no
name, email, GitHub username, or USC id. There is no self-signup.

Repo layout:

```
web/          the app (Vercel project dso576; src/app = URLs, src/lib = logic)
db/           canonical schema.sql + migrations/
data/         quiz content, core config (instructors/sections/schedule/calendar)
scripts/      offline Python pipeline (uv; direct Postgres via DATABASE_URL)
docs/         this documentation set
development/  plans + dated work logs (history — not reference docs);
              development/shared/FERPA_DEIDENT_PLAN.md is the de-identification
              decision record
```

## URL map

| URL | What | Access |
|---|---|---|
| `/` | Smart redirect, no page of its own: student → `/hw`, instructor → `/admin`; **signed out → `/setup` (week 1) then `/hw`**, admin-overridable to force either via the Overview tab (`app_settings.landing_mode`; every gated page also shows the inline sign-in card) | public |
| `/quiz` | Practice quiz (autosave, commit-to-reveal, auto-graded parts + AI feedback on open parts) | student login |
| `/class` | In-class live question for the student's section | student login |
| `/hw` (`/homework` = alias) | This week's checklist: repo to clone + GitHub link, instructions, due items | student login |
| `/calendar` | Own section's term calendar (current week highlighted) + section-specific syllabus PDF when published | student login |
| `/me` | Student home: the account card — **your handle** + the where-your-code-lives reminder (the code is never shown) — check-in first, one-line week/session reminder, then quiz/in-class history | student login |
| `/setup`, `/setup/[os]` | Laptop-setup pathway — **fully public and code-optional** — 9 required chapters, in order: Start here → Meet your computer (makes the `~/dso576` course folder) → Create GitHub → Claim AI benefits → Install core software → Set up Python/AI (clones the PUBLIC **setup TEST repo** `pengshi-usc/00-setup` → `uv sync` → `uv run hello.py`) → Check everything works (`bash check_setup.sh`) → **Pre-Course Survey** (a USC **Qualtrics** form; moved here 2026-08-16 — after the install pathway, so it is the last thing owed rather than a mid-install detour) → Sign in & find course material (the finish line: optional sign-in + "your home base is /hw"). Sign-in is offered, never required; NO course-repo names live here (those are per-section, on `/hw`). The default signed-out landing in week 1 | public |
| `/setup/extras` | OPTIONAL add-ons, moved OFF the required pathway (Claude Code, PostgreSQL, Supabase, deploy, Node) — "you're already done with setup". Linked from the completion screen + pathway end-notes | public |
| `/help` | Setup/IT FAQ tab + Glossary tab (incl. "How your account works") | public |
| `/admin` | Instructor console — tabs: Live Class (default) · Questions · Quizzes · Homework · Accounts · Overview | instructor login |
| `/admin/account/[id]` | Office-hours dossier for one account | instructor login |
| `/admin/projector` | Anonymous full-screen view of the live in-class question (counts/tally only; "Show results" / "Reveal answer" toggles) for the projected screen | instructor login |

Every gated page shows the same inline sign-in card (`web/src/components/shared/SignInCard.tsx`);
the URL never changes. **Sign-in is an access code only** — no signup, no
email+GitHub path. There is no account-creation route: accounts are pre-minted
offline (see the routing table below). `/profile` is gone (there is no in-app
profile — background/interests move to the out-of-app Pre-Course Survey).

## The routing table — changing X? edit Y, test Z, read doc W

| Changing… | Edit code at | Tests | Doc |
|---|---|---|---|
| **Quiz content** (questions, draws, routes) | ONE authoring file per module: `data/ps-quiz-NN.json` (markdown prompt + parts with inline keys; format contract: [`QUIZ_BANK_SPEC.md`](QUIZ_BANK_SPEC.md) + machine schema `data/quiz.schema.json`) → `scripts/seed_questions.py` (validates, then key-splits into student-safe `parts` + reveal-only `answer_key`) | `cd scripts && uv run pytest`; seed with `--dry-run` first | [EXTENDING.md](EXTENDING.md) §1 |
| **Per-instructor quiz variants** (whose Quiz N a section serves; a co-instructor publishing their own banks/homework without repo write access) | Ownership + the prefer-own-then-fall-back-to-default rule: `web/src/lib/quiz/ownership.ts` (+ `DEFAULT_CONTENT_OWNER` in `web/src/lib/core/instructors.ts`); the scoped DB role and its RLS policies: `db/migrations/202619_authoring_role.sql`; their push tooling: `scripts/seed_questions.py` / `scripts/seed_homework.py` with `--data-dir` | `web/src/lib/quiz/ownership.test.ts`; `cd scripts && uv run pytest`; `uv run check_authoring_role.py --write-probe` (needs `AUTHOR_DATABASE_URL`) | [AUTHORING_HANDOFF.md](AUTHORING_HANDOFF.md); [OPERATIONS.md](OPERATIONS.md) §21 |
| **Sample-quiz sizing** (per-sample size S, expected samples E, participation target R = min(S × E, pool)) | Runtime knobs (override + expected samples) = the `/admin` Quizzes tab's **Sample quiz settings (per quiz)** card → route `web/src/app/api/admin/quiz/sample-settings`; the S/E_eff/R math lives in `web/src/lib/quiz/samples.ts` (the single helper every consumer goes through); S's seed value = Σ `draws` counts in `data/ps-quiz-NN.json` via `scripts/seed_questions.py` | `web/src/lib/quiz/samples.test.ts`, the sample-settings route test | [OPERATIONS.md](OPERATIONS.md) §2b; decision record `development/shared/SAMPLE_QUIZZES_PLAN.md` |
| **Bank handoff spec** (the content agent's authoring contract) | [`docs/QUIZ_BANK_SPEC.md`](QUIZ_BANK_SPEC.md) + `data/quiz.schema.json` — keep in lockstep with the seeder's checks (the spec quotes `seed_questions.py`'s exact error strings) and the `PART_KINDS` registry | `cd scripts && uv run pytest` (`test_seed_questions.py`); registry↔schema pin in `web/src/lib/quiz/parts.test.ts` | the spec itself |
| **Bank expansion** (generating NEW questions from finalized samples) | [`docs/QUIZ_BANK_GENERATION.md`](QUIZ_BANK_GENERATION.md) — the reviewed generation prompt: fill its parameter table, hand it to the content agent (dry-run only; Peng reviews + seeds). Includes the capability-request escalation for unsupported question shapes | the report the prompt mandates (executed key transcripts, cue audit, immutability proof) | the doc itself |
| **Quiz part kinds** (add/change a kind: `choice`/`multi_select`/`table`/`blanks`/`text`/`code`) | registry `web/src/lib/quiz/parts.ts` (`PART_KINDS`) + one input+reveal component `web/src/components/shared/quiz-parts/<Kind>Part.tsx`; kind enum in `data/quiz.schema.json` | `web/src/lib/quiz/parts.test.ts`, `web/src/components/shared/quiz-parts/parts-components.test.tsx`, shared fixtures `web/src/lib/quiz/fixtures/answered-fixtures.json` | [EXTENDING.md](EXTENDING.md) §1 |
| **AI feedback model chain** (which OpenRouter models, in what order) | `web/src/lib/quiz/llm-config.ts` — the ONLY place; re-pick it by running the bake-off `web/src/lib/quiz/llm-bakeoff.test.ts` (`LLM_BAKEOFF=1`), never from memory | `llm-config.test.ts` (live slug check), `llm-bakeoff.test.ts` (manual) | `development/memory/llm-model-bakeoff.md` |
| **Quiz behavior** (attempt engine, reveal, AI feedback, download) | `web/src/lib/quiz/` (`parts.ts` — the per-kind registry, `attempt.ts`, `selection.ts`, `strip.ts`, `llm.ts`, `llm-config.ts`), routes `web/src/app/api/quiz/*`, UI `web/src/components/quiz/` + the shared per-kind part components `web/src/components/shared/quiz-parts/` | `web/src/lib/quiz/*.test.ts` | [ARCHITECTURE.md](ARCHITECTURE.md) |
| **Quiz exports** (grading pulls, grade CSVs) | `scripts/pull_responses.py` (per-student Markdown grading copies, per-part rendering) + `scripts/export_grades.py` (`responses.csv`/`summary.csv`, scored `auto_parts_correct`/`auto_parts_total`) | `uv run pytest` (`test_pull_responses.py`, `test_export_grades.py`) | [ANALYTICS.md](ANALYTICS.md) §2 |
| **In-class question bank** | Version-controlled bank (starter templates + per-module `mNN-` sets, e.g. Module 1's `m01-*`): `web/src/lib/class/questions.seed.json`; admin UI (Questions tab) for ad-hoc items — code: `web/src/lib/class/questions.ts`, `web/src/components/admin/QuestionsTab.tsx` | `web/src/lib/class/questions.test.ts` (incl. seed parse + pinned answers) | [OPERATIONS.md](OPERATIONS.md) §1 |
| **Live-class flow** (open/extend/close, submissions, monitor, projector) | `web/src/lib/class/` (`sessions.ts`, `live.ts`, `tally.ts`), routes `web/src/app/api/class/*` + `api/admin/class/*`, UI `StudentLive.tsx` / `LiveClassTab.tsx` / `ProjectorView.tsx` | `web/src/lib/class/*.test.ts`, `web/src/app/api/admin/class/route.test.ts` + `projector/route.test.ts` | [ARCHITECTURE.md](ARCHITECTURE.md), [OPERATIONS.md](OPERATIONS.md) §1 |
| **Homework weeks** (per-section instructions, clone repo, due items, Gradescope assignment link) | Admin UI (Homework tab) — code: `web/src/lib/hw/homework.ts`, routes `web/src/app/api/admin/hw/*` + `api/hw`, UI `AdminHomework.tsx` / `HomeworkView.tsx` (each week has ONE shared `clone_repo`; optional `gradescope_url` renders the submission action) | `web/src/lib/hw/homework.test.ts`, `web/src/components/hw/HomeworkView.parts.test.tsx`, `web/src/app/api/admin/hw/route.test.ts` | [OPERATIONS.md](OPERATIONS.md) §3 |
| **Calendar** (dates, units, due notes, section-specific syllabus link) | `data/calendar.csv` → `scripts/import_core.py` (per-section replace); syllabus assets + section mapping in `web/public/syllabi/` and `web/src/content/site.ts`; read code `web/src/lib/hw/calendar.ts`, `currentWeek.ts`, UI `CalendarView.tsx` | `web/src/lib/hw/calendar.test.ts`, `currentWeek.test.ts`, `web/src/content/site.test.ts` | [OPERATIONS.md](OPERATIONS.md) §19 |
| **Setup stages** (the laptop-setup pathway copy) | `web/src/content/stages.ts` — `getStages(os)` = the 9 required chapters; `getExtras(os)` = the optional add-ons for `/setup/extras` (+ `site.ts` constants: `SETUP_TEST_REPO`/`SETUP_TEST_REPO_CLONE`/`SETUP_TEST_FOLDER`, `PRE_COURSE_SURVEY_URL`). Components `web/src/components/setup/` (`AccountStep` = code-optional sign-in only, no clone), page `web/src/app/setup/extras/page.tsx`. Tests `stages.test.ts` | `web/src/content/stages.test.ts` + build + eyeball `/setup/[os]` & `/setup/extras` | [EXTENDING.md](EXTENDING.md) §3 |
| **Signed-out landing toggle** (`/` in week 1 → setup, later → hw; force either) | `web/src/lib/core/settings.ts` (`landing_mode`, resolver) + `web/src/app/api/admin/settings/landing/route.ts`, resolved in `web/src/app/page.tsx`, UI = Overview tab control (`OverviewTab.tsx`) | `web/src/lib/core/settings.test.ts`, `web/src/app/api/admin/settings/landing/route.test.ts` | [OPERATIONS.md](OPERATIONS.md) §2a, [DATA_MODEL.md](DATA_MODEL.md) |
| **Help / glossary copy** | `web/src/content/help.ts` (incl. "How your account works"), `web/src/content/glossary.ts` | build + eyeball `/help` | — |
| **Check-ins** | `web/src/lib/me/` (`checkins.ts`, `limits.ts`, `nudge.ts`), routes `web/src/app/api/me/*`, UI `MePage.tsx` (/me), `CheckinNudge.tsx` | `web/src/lib/me/*.test.ts`, `web/src/app/api/me/routes.test.ts` | [DATA_MODEL.md](DATA_MODEL.md) |
| **Accounts** (handles, codes, participation, at-risk) | Admin UI (Accounts tab) — code: `web/src/lib/core/accounts.ts`, routes `web/src/app/api/admin/accounts/*`; accounts are minted offline: `scripts/provision_codes.py` (in-app Add is emergency-only) | `web/src/lib/core/accounts.test.ts`, `web/src/app/api/admin/accounts/route.test.ts` | [OPERATIONS.md](OPERATIONS.md) |
| **Account lifecycle** (provision / purge) | `scripts/provision_codes.py` (THE minter — N anonymous handle+code pairs per section), `scripts/purge_term.py` (end-of-term), `scripts/identifiers.py` (the shared handle/code spec) | `uv run pytest` (`test_provision_codes.py`, `test_purge_term.py`, `test_identifiers.py`) | [OPERATIONS.md](OPERATIONS.md) §4 |
| **De-identification guards** | `scripts/check_deident.py` + `scripts/deident_tables.py` (the enforced table set); web `identity-sweep` + serialization guards, `access-code-exposure.test.ts` | `uv run pytest test_check_deident.py`; `web/…/*.test.ts` | [ARCHITECTURE.md](ARCHITECTURE.md) §4, [DATA_MODEL.md](DATA_MODEL.md) |
| **Auth / session** (login, cookies, scopes) | `web/src/lib/auth/` + `web/src/lib/core/identity.ts` (the handle/code spec), routes `web/src/app/api/auth/*`; shared fixture `web/src/lib/core/fixtures/identifier-fixtures.json` | `web/src/lib/auth/cookies.test.ts`, `core/identity.test.ts` | [ARCHITECTURE.md](ARCHITECTURE.md) §2 |
| **Preview mode** (instructor-as-student; exclusions) | `web/src/lib/core/preview.ts`, routes `web/src/app/api/admin/preview/*`, UI `web/src/components/admin/PreviewBar.tsx` + `shared/PreviewBanner.tsx`; exclusion filters live at each aggregation site (grep `preview_owner` / `is_preview`) | `web/src/lib/core/preview.test.ts`, `web/src/app/api/admin/preview/route.test.ts`, the `*.preview.test.ts` exclusion suites | [OPERATIONS.md](OPERATIONS.md) §16, [DATA_MODEL.md](DATA_MODEL.md) |
| **Styles / design** | `web/src/styles/` — ordered: `tokens.css` → `base.css` → `chrome.css` → `components.css` → per-area (`quiz/class/hw/me/setup/admin.css`) | build + eyeball; keep gold-never-text-on-white | [ARCHITECTURE.md](ARCHITECTURE.md) §5 |
| **DB schema** | `db/migrations/` (new file or append to the pending cumulative one) + update `db/schema.sql` | `cd scripts && uv run check_rls.py` after applying | [DATA_MODEL.md](DATA_MODEL.md) |
| **Scripts** (offline pipeline) | `scripts/*.py` (uv-managed; see `scripts/README.md`) — incl. `provision_codes.py`, `export_accounts.py`, `purge_term.py`, `check_deident.py`, `identifiers.py` | `uv run pytest` + `uv run ruff check .`; every CLI has `--dry-run`/`--help` | [OPERATIONS.md](OPERATIONS.md), [ANALYTICS.md](ANALYTICS.md) |
| **Quiz advance / crons** | `web/src/lib/quiz/advance.ts` (self-heal on quiz load = primary) + `web/vercel.json` (the ONLY cron: `advance-sections`, class-aligned daily fires = backstop) + `web/src/app/api/cron/advance-sections/route.ts` | `web/src/lib/quiz/advance.test.ts`, route test + `web/src/lib/quiz/schedule.test.ts` | [OPERATIONS.md](OPERATIONS.md) §2 |
| **Deploy / env** | Vercel project `dso576` from `web/`; vars in `web/.env.example` | `cd web && npm test && npm run build`, then preview → prod | [OPERATIONS.md](OPERATIONS.md) §14 |

## The docs

- [ARCHITECTURE.md](ARCHITECTURE.md) — layers, auth design (pseudonymous accounts), route map, invariants
- [DATA_MODEL.md](DATA_MODEL.md) — every table, who writes it, the pseudonymity + timestamp policy, RLS
- [OPERATIONS.md](OPERATIONS.md) — the professor's runbook: pre-term mint, weekly rhythm, GitHub flip, end-of-term purge
- [EXTENDING.md](EXTENDING.md) — add/revise a quiz, add a section/instructor, add a page
- [QUIZ_BANK_SPEC.md](QUIZ_BANK_SPEC.md) — the self-contained quiz-authoring contract (handed to the content agent)
- [ANALYTICS.md](ANALYTICS.md) — participation formulas + offline analysis exports

Agent ground rules (definition of done) live in the root [`CLAUDE.md`](../CLAUDE.md).
