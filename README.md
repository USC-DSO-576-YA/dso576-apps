# DSO-576 App

The course app for **DSO-576 "Python and Agentic Coding for Business
Analytics"** (USC Marshall, MSBA) — one Next.js app on one domain,
**https://dso576.vercel.app** (Vercel project `dso576` — no hyphen). It consolidated the
three previous apps (setup site, practice quiz, in-class tool) in 2026-07;
their code lives only in git history. Course content (syllabus, design, exams,
planning) lives in the separate [`dso576-course-contents`] repo.

[`dso576-course-contents`]: https://github.com/pengshi-usc/dso576-course-contents

## What's where

| Path | What |
|---|---|
| `web/` | The app — `src/app` (URLs + API routes), `src/lib` (layered logic), `src/components`, `src/content` (setup/help copy), `src/styles` |
| `db/` | Canonical `schema.sql` + `migrations/` |
| `data/` | Quiz content (`ps-quiz-NN.json` per-module files) + core config (`instructors.json`, `sections.json`, `quiz_schedule.csv`, `calendar.csv`) |
| `scripts/` | Offline Python pipeline (seeding, account minting, exports, de-identification guards) |
| `docs/` | **The documentation — start at [`docs/OVERVIEW.md`](docs/OVERVIEW.md)** |
| `development/` | Plans + dated work logs (history) |

## URLs

`/` landing · `/quiz` practice quiz · `/class` live in-class question ·
`/hw` this week's homework · `/calendar` section calendar · `/me` student
homepage · `/setup` laptop setup pathway (public) · `/help` FAQ + glossary ·
`/admin` instructor console. One session cookie covers everything.

## Dev quickstart

```bash
# The app
cd web && npm install && npm run dev     # http://localhost:3000
npm test && npm run build                # the green bar that matters

# The scripts (Python, uv-managed)
cd scripts && uv sync
uv run provision_codes.py --help         # every script has --help; writers are dry-run by default
```

Secrets are gitignored: repo-root `.env` (scripts + canonical copy) and
`web/.env.local` (the app). Variable templates with placeholders:
[`.env.example`](.env.example) and [`web/.env.example`](web/.env.example).

## Docs

- [`docs/OVERVIEW.md`](docs/OVERVIEW.md) — entry point + the "changing X? →
  edit Y, test Z, read W" routing table
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — layers, auth, routes, invariants
- [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) — every table, ownership, RLS
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — the professor's weekly runbook
- [`docs/EXTENDING.md`](docs/EXTENDING.md) — add a quiz / section / page
- [`docs/ANALYTICS.md`](docs/ANALYTICS.md) — participation formulas + offline analysis

Agents: the ground rules are in [`CLAUDE.md`](CLAUDE.md).
