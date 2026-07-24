# DSO-576 App — Overview (start here)

One Next.js app serves everything for **DSO-576 "Algorithmic Thinking with
Python: AI-Assisted Analytics"** on a single domain (**https://dso-576.vercel.app**),
so one session cookie covers every page. It replaced three separate apps
(setup site, practice quiz, in-class tool) in the 2026-07 consolidation
(`development/shared/CONSOLIDATION_PLAN.md`); the old code lives only in git
history.

Repo layout:

```
web/          the app (Vercel project dso-576; src/app = URLs, src/lib = logic)
db/           canonical schema.sql + migrations/
data/         quiz content, core config (instructors/sections/schedule/calendar)
scripts/      offline Python pipeline (uv; direct Postgres via DATABASE_URL)
docs/         this documentation set
development/  plans + dated work logs (history — not reference docs)
```

## URL map

| URL | What | Access |
|---|---|---|
| `/` | Smart redirect, no page of its own: student → `/hw`, instructor → `/admin`; signed out → `/setup` while any real section is enrolling, else `/hw` (inline sign-in card) | public |
| `/quiz` | Practice quiz (autosave, commit-to-reveal, auto-graded parts + AI feedback on open parts) | student login |
| `/class` | In-class live question for the student's section | student login |
| `/hw` (`/homework` = alias) | This week's checklist: repo to clone + GitHub link, instructions, due items | student login |
| `/calendar` | Own section's term calendar (current week highlighted) | student login |
| `/me` | Student home: check-in first, one-line week/session reminder, then quiz/in-class history + repos | student login |
| `/profile` | Profile edit form (split out of `/me`; usually filled once) | student login |
| `/setup`, `/setup/[os]` | Laptop-setup pathway + account creation (finishing signup logs you in) | public |
| `/help` | Setup/IT FAQ tab + Glossary tab | public |
| `/admin` | Instructor console — tabs: Live Class (default) · Questions · Quizzes · Homework · Roster · Overview | instructor login |
| `/admin/student/[id]` | Office-hours dossier for one student | instructor login |
| `/admin/projector` | Anonymous full-screen view of the live in-class question (counts/tally only; "Show results" / "Reveal answer" toggles) for the projected screen | instructor login |

Every gated page shows the same inline sign-in card (`web/src/components/shared/SignInCard.tsx`);
the URL never changes. Sign-in is an access code, or (while the roster is
open) USC email + GitHub username, or the "I'm new" signup form.

## The routing table — changing X? edit Y, test Z, read doc W

| Changing… | Edit code at | Tests | Doc |
|---|---|---|---|
| **Quiz content** (questions, draws, routes) | ONE authoring file per module: `data/quiz-NN.json` (markdown prompt + parts with inline keys; format contract: [`QUIZ_BANK_SPEC.md`](QUIZ_BANK_SPEC.md) + machine schema `data/quiz.schema.json`) → `scripts/seed_questions.py` (validates, then key-splits into student-safe `parts` + reveal-only `answer_key`) | `cd scripts && uv run pytest`; seed with `--dry-run` first | [EXTENDING.md](EXTENDING.md) §1 |
| **Bank handoff spec** (the content agent's authoring contract) | [`docs/QUIZ_BANK_SPEC.md`](QUIZ_BANK_SPEC.md) + `data/quiz.schema.json` — keep in lockstep with the seeder's checks (the spec quotes `seed_questions.py`'s exact error strings) and the `PART_KINDS` registry | `cd scripts && uv run pytest` (`test_seed_questions.py`); registry↔schema pin in `web/src/lib/quiz/parts.test.ts` | the spec itself |
| **Bank expansion** (generating NEW questions from finalized samples) | [`docs/QUIZ_BANK_GENERATION.md`](QUIZ_BANK_GENERATION.md) — the reviewed generation prompt: fill its parameter table, hand it to the content agent (dry-run only; Peng reviews + seeds). Includes the capability-request escalation for unsupported question shapes | the report the prompt mandates (executed key transcripts, cue audit, immutability proof) | the doc itself |
| **Quiz part kinds** (add/change a kind: `choice`/`multi_select`/`table`/`blanks`/`text`/`code`) | registry `web/src/lib/quiz/parts.ts` (`PART_KINDS`) + one input+reveal component `web/src/components/shared/quiz-parts/<Kind>Part.tsx`; kind enum in `data/quiz.schema.json` | `web/src/lib/quiz/parts.test.ts`, `web/src/components/shared/quiz-parts/parts-components.test.tsx`, shared fixtures `web/src/lib/quiz/fixtures/answered-fixtures.json` | [EXTENDING.md](EXTENDING.md) §1 |
| **Quiz behavior** (attempt engine, reveal, AI feedback, download) | `web/src/lib/quiz/` (`parts.ts` — the per-kind registry, `attempt.ts`, `selection.ts`, `strip.ts`, `llm.ts`, `llm-config.ts`), routes `web/src/app/api/quiz/*`, UI `web/src/components/quiz/` + the shared per-kind part components `web/src/components/shared/quiz-parts/` | `web/src/lib/quiz/*.test.ts` | [ARCHITECTURE.md](ARCHITECTURE.md) |
| **Quiz exports** (grading pulls, grade CSVs) | `scripts/pull_responses.py` (per-student Markdown grading copies, per-part rendering) + `scripts/export_grades.py` (`responses.csv`/`summary.csv`, scored `auto_parts_correct`/`auto_parts_total`) | `uv run pytest` (`test_pull_responses.py`, `test_export_grades.py`) | [ANALYTICS.md](ANALYTICS.md) §2 |
| **In-class question bank** | Admin UI (Questions tab) — code: `web/src/lib/class/questions.ts`, `web/src/components/admin/QuestionsTab.tsx`; starter bank `web/src/lib/class/questions.seed.json` | `web/src/lib/class/questions.test.ts` | [OPERATIONS.md](OPERATIONS.md) §1 |
| **Live-class flow** (open/extend/close, submissions, monitor, projector) | `web/src/lib/class/` (`sessions.ts`, `live.ts`, `tally.ts`), routes `web/src/app/api/class/*` + `api/admin/class/*`, UI `StudentLive.tsx` / `LiveClassTab.tsx` / `ProjectorView.tsx` | `web/src/lib/class/*.test.ts`, `web/src/app/api/admin/class/route.test.ts` + `projector/route.test.ts` | [ARCHITECTURE.md](ARCHITECTURE.md), [OPERATIONS.md](OPERATIONS.md) §1 |
| **Homework weeks** (per-section instructions, templates, provisioning) | Admin UI (Homework tab) — code: `web/src/lib/hw/homework.ts`, routes `web/src/app/api/admin/hw/*` + `api/hw`, UI `AdminHomework.tsx` / `HomeworkView.tsx` | `web/src/lib/hw/homework.test.ts`, `web/src/app/api/admin/hw/route.test.ts` | [OPERATIONS.md](OPERATIONS.md) §3 |
| **Calendar** (dates, units, due notes) | `data/calendar.csv` → `scripts/import_core.py` (per-section replace); read code `web/src/lib/hw/calendar.ts`, `currentWeek.ts`, UI `CalendarView.tsx` | `web/src/lib/hw/calendar.test.ts`, `currentWeek.test.ts` | [OPERATIONS.md](OPERATIONS.md) §8 |
| **Setup stages** (the laptop-setup pathway copy) | `web/src/content/stages.ts` (+ `site.ts` for repo/course constants), components `web/src/components/setup/` | build + eyeball `/setup/[os]`; provisioning tests `web/src/app/api/setup/provision/route.test.ts` | [EXTENDING.md](EXTENDING.md) §3 |
| **Help / glossary copy** | `web/src/content/help.ts`, `web/src/content/glossary.ts` | build + eyeball `/help` | — |
| **Profile / check-ins** | `web/src/lib/me/` (`profile.ts`, `limits.ts`, `nudge.ts`), routes `web/src/app/api/me/*`, UI `MePage.tsx` (/me), `ProfilePage.tsx` (/profile), `CheckinNudge.tsx` | `web/src/lib/me/*.test.ts`, `web/src/app/api/me/routes.test.ts` | [DATA_MODEL.md](DATA_MODEL.md) |
| **Roster** (students, codes, GitHub usernames, enrollment lock) | Admin UI (Roster tab) — code: `web/src/lib/core/roster.ts`, routes `web/src/app/api/admin/roster/*` + `api/admin/enrollment`; bulk: `scripts/import_roster.py` | `web/src/lib/core/roster.test.ts`, `web/src/app/api/admin/roster/route.test.ts` | [OPERATIONS.md](OPERATIONS.md) §4–6 |
| **Auth / session** (login, signup, cookies, scopes) | `web/src/lib/auth/` + `web/src/lib/core/identity.ts`, routes `web/src/app/api/auth/*` | `web/src/lib/auth/cookies.test.ts`, `core/identity.test.ts` | [ARCHITECTURE.md](ARCHITECTURE.md) §2 |
| **Preview mode** (instructor-as-student; exclusions) | `web/src/lib/core/preview.ts`, routes `web/src/app/api/admin/preview/*`, UI `web/src/components/admin/PreviewBar.tsx` + `shared/PreviewBanner.tsx`; exclusion filters live at each aggregation site (grep `preview_owner` / `is_preview`) | `web/src/lib/core/preview.test.ts`, `web/src/app/api/admin/preview/route.test.ts`, the `*.preview.test.ts` exclusion suites | [OPERATIONS.md](OPERATIONS.md) §11, [DATA_MODEL.md](DATA_MODEL.md) |
| **Styles / design** | `web/src/styles/` — ordered: `tokens.css` → `base.css` → `chrome.css` → `components.css` → per-area (`quiz/class/hw/me/setup/admin.css`) | build + eyeball; keep gold-never-text-on-white | [ARCHITECTURE.md](ARCHITECTURE.md) §5 |
| **DB schema** | `db/migrations/` (new file or append to the pending cumulative one) + update `db/schema.sql` | `cd scripts && uv run check_rls.py` after applying | [DATA_MODEL.md](DATA_MODEL.md) |
| **Scripts** (offline pipeline) | `scripts/*.py` (uv-managed; see `scripts/README.md`) | `uv run pytest` + `uv run ruff check .`; every CLI has `--dry-run`/`--help` | [OPERATIONS.md](OPERATIONS.md), [ANALYTICS.md](ANALYTICS.md) |
| **Quiz advance / crons** | `web/src/lib/quiz/advance.ts` (self-heal on quiz load = primary) + `web/vercel.json` (the ONLY cron: `advance-sections`, class-aligned daily fires = backstop) + `web/src/app/api/cron/advance-sections/route.ts` | `web/src/lib/quiz/advance.test.ts`, route test + `web/src/lib/quiz/schedule.test.ts` | [OPERATIONS.md](OPERATIONS.md) §2, §9 |
| **Deploy / env** | Vercel project `dso-576` from `web/`; vars in `web/.env.example` | `cd web && npm test && npm run build`, then preview → prod | [OPERATIONS.md](OPERATIONS.md) §9 |

## The docs

- [ARCHITECTURE.md](ARCHITECTURE.md) — layers, auth design, route map, invariants
- [DATA_MODEL.md](DATA_MODEL.md) — every table, who writes it, login phases, RLS
- [OPERATIONS.md](OPERATIONS.md) — the professor's weekly runbook
- [EXTENDING.md](EXTENDING.md) — add/revise a quiz, add a section/instructor, add a page
- [QUIZ_BANK_SPEC.md](QUIZ_BANK_SPEC.md) — the self-contained quiz-authoring contract (handed to the content agent)
- [ANALYTICS.md](ANALYTICS.md) — participation formulas + offline analysis exports

Agent ground rules (definition of done) live in the root [`CLAUDE.md`](../CLAUDE.md).
