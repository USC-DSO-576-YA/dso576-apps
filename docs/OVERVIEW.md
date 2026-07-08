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
| `/quiz` | Practice quiz (autosave, commit-to-reveal, AI feedback on short answers) | student login |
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
| **Quiz content** (questions, blueprints, MCQs) | `data/quiz-NN.json`, `data/mcqs-quiz-NN.json`, per-week short-answer banks `data/banks/<slug>/round{1,2}.md` — a week needs only the banks its blueprint draws from (missing needed round → shared placeholder + loud warning) → `scripts/seed_questions.py` (+ `scripts/enrich_mcq_explanations.py` for MCQs) | `cd scripts && uv run pytest`; seed with `--dry-run` first | [EXTENDING.md](EXTENDING.md) §1; bank format: [`data/banks/README.md`](../data/banks/README.md) |
| **Quiz behavior** (attempt engine, reveal, AI feedback, download) | `web/src/lib/quiz/` (`attempt.ts`, `selection.ts`, `strip.ts`, `llm.ts`, `llm-config.ts`), routes `web/src/app/api/quiz/*`, UI `web/src/components/quiz/` | `web/src/lib/quiz/*.test.ts` | [ARCHITECTURE.md](ARCHITECTURE.md) |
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
- [ANALYTICS.md](ANALYTICS.md) — participation formulas + offline analysis exports

Agent ground rules (definition of done) live in the root [`CLAUDE.md`](../CLAUDE.md).
