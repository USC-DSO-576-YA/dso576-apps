# course_website — progress log

Append-only, newest on top. See `../README.md` for the entry format.

## 2026-06-30 — Multi-instructor migration Phase 4 (setup site code)
- Made the setup site data-driven + multi-instructor per MIGRATION_PLAN §3.1/§3.1b/§2.5/§3.4.
- Sections/instructors now come from the quiz app's `GET /api/sections` over HTTP
  (via a thin same-origin proxy); removed the hardcoded `SECTIONS`/`SectionId`/`isSection`
  from `content/site.ts`. Added `RealSection`/`Instructor` types, a `formatMeeting`
  day/time formatter, and a `quizAppUrl()` helper (derived from `COURSE_APPS`, overridable
  by `QUIZ_APP_URL`).
- `AccountLink.tsx` is async: fetches `/api/sections` on mount with loading/error/empty
  states; adds a Professor select that filters the Section select; renders option labels
  from `meeting_days`+`meeting_time`; shows the access code + per-instructor org copy.
- Enrollment lifecycle gate (§3.1b): `validateProfile` is async — resolves email existence
  first (existing → relink, section/professor ignored; new → require section∈professor AND
  `enrollment_open`, else `enrollment_closed`). `upsertProfile` splits new-vs-existing.
- Per-instructor org provisioning (§2.5): `github.ts`/`provision.ts` thread `org`, resolved
  from student→section→instructor→github_org; `cw_repos.org` column added; stale
  `USC-DSO-576-Shi` defaults → `USC-DSO-576-PS`.
- Access code minted+displayed (§3.1/E1) via quiz app `POST /api/ensure-code`, surfaced in
  `/api/profile` + `/api/provision` responses and the saved UI.
- Files: content/{site.ts,stages.ts}, components/{AccountLink.tsx,Pathway.tsx},
  lib/{sections.ts(new),validate.ts,students.ts,provision.ts,github.ts,profile.ts},
  app/api/{sections(new),profile,provision}/route.ts, db/schema.sql, .env.example
- Verify: `npm run build` passes (typecheck clean). `npm run lint` not runnable repo-wide
  (no ESLint config in any of the three apps; `next lint` prompts interactively) —
  pre-existing, unchanged. No test runner in this app (quiz app owns tests).

<!-- ## YYYY-MM-DD — Short title
- What changed and why.
- Files: apps/course_website/...
- Backlog: closes "<title>" -->
