# `web/` — Next.js app (student & admin UI + server API)

The deployable web app. Built with **Next.js (App Router) + TypeScript + React**;
runs on Vercel. The browser only ever calls our own API routes; those routes do
all the database work server-side and strip every instructor-only field before
responding.

> Architecture, request lifecycle, and the "where to change X" runbook live in
> [`../OUTLINE.md`](../OUTLINE.md). This file is the **file-by-file reference**.
> Setup/run/deploy steps are in [`../README.md`](../README.md).

## Layout

```
web/
├─ src/
│  ├─ app/                 # routes (App Router): pages + API handlers
│  │  ├─ page.tsx          # "/"        student entry (reads ?module=<slug>) → <StudentApp>
│  │  ├─ admin/page.tsx    # "/admin"   → <AdminApp>
│  │  ├─ layout.tsx        # root HTML shell + global CSS
│  │  ├─ globals.css       # all styling (dark theme, toasts, code editor, inputs box)
│  │  └─ api/**/route.ts   # the server API (see table below)
│  ├─ lib/                 # framework-free domain logic (the "brains")
│  └─ components/          # React UI ("use client")
├─ next.config.ts · vitest.config.ts · next-env.d.ts
```

Run it: see [`../README.md`](../README.md) (`npm install`, `npm run dev`,
`npm test`).

---

## API routes — `src/app/api/**/route.ts`

Each file exports an HTTP method handler. All return JSON; errors come back as
`{ error: "code" }` via `lib/http.ts`. Student routes require the `pq_session`
cookie; admin routes require `pq_admin`.

| Route | Method | Purpose |
|---|---|---|
| `api/session` | POST | Validate `{module, code}` (module = slug); create or resume the attempt (**persists the stratified selection on first creation**); set `pq_session`. |
| `api/attempt` | GET | The student's persisted questions (keys stripped), saved answers, progress, submit/timing flags. |
| `api/response` | POST | Autosave one answer (`{question_id, answer_text?, selected_choice?}`); upserts `responses`. |
| `api/submit` | POST | Hard lock. Allowed only when every graded slot is answered. |
| `api/download` | GET | Markdown of the student's own questions + own answers (no correct answers). |
| `api/practice-more` | POST | After submit, on an open module: add one extra practice question (no keys). |
| `api/admin/login` | POST | Constant-time password check → sets `pq_admin`. |
| `api/admin/students` | GET/POST | List roster / add a student. |
| `api/admin/codes` | POST | Mint access codes for `{module, student_ids[]}` (module = slug). |
| `api/admin/progress` | GET | Completion stats for `?module=<slug>`. |

✎ **To add an endpoint:** create `src/app/api/<name>/route.ts`, export
`GET`/`POST`, wrap the body in `guard()` (from `lib/http.ts`), read auth with
`readSession`/`readAdmin` (from `lib/auth.ts`).

---

## `src/lib/` — domain logic (start here to understand behavior)

Framework-light modules; most are pure and unit-tested. **This is where most
logic changes happen.**

| File | Responsibility | ✎ Edit here to… |
|---|---|---|
| `types.ts` | All shared types. Note `QuestionRow` (full, with instructor fields incl. `module_id`) vs `ClientQuestion` (safe, no keys); `ModuleTiming` carries `slug`. | add/rename a field on questions, responses, or the blueprint. |
| `selection.ts` | **Pure** stratified selection: one question per blueprint slot, no repeats, with difficulty-widening fallback. | change how questions are chosen or how ties/shortages are handled. (Tested in `selection.test.ts`.) |
| `attempt.ts` | The big DB module: look up modules (`getModuleBySlug` / `getModuleById`, returning `ModuleRow`), validate codes, create/resume attempts, **persist the selection**, load attempt state (`AttemptState.module`, calling `strip.ts`), upsert responses, the submit gate, add practice questions. | change anything about attempts, persistence, ordering, autosave, or the submit rule. |
| `strip.ts` | The single boundary that converts `QuestionRow → ClientQuestion`, dropping instructor-only fields. `assertNoInstructorFields` is a deep runtime guard. | change what the client is allowed to see. (Tested in `strip.test.ts`.) |
| `answered.ts` | The one definition of "answered" + counters. **Must match `scripts/answered.py`.** | change what counts as a completed answer. (Tested in `answered.test.ts`.) |
| `auth.ts` | Read/write the `pq_session` and `pq_admin` cookies; `SessionPayload` shape (carries `module_id`). | change session contents or cookie behavior. |
| `cookies.ts` | HMAC sign/verify with embedded expiry; constant-time compare. | change token signing/expiry. (Tested in `cookies.test.ts`.) |
| `supabase.ts` | The single server-only service-role client (bypasses RLS). Never import into a client component. | change DB connection/URL normalization. |
| `admin.ts` | Admin DB helpers: add students, mint codes (`generateCodesForModule(slug, …)`), compute completion (`getModuleProgress(slug)`, bulk queries — no N+1). Mirrors the seed scripts. | change admin-side data operations. |
| `download.ts` | Build the student's download Markdown (own Q&A only, no keys). | change the download format. |
| `codes.ts` | Access-code generator (8 chars, unambiguous alphabet). Matches `seed_roster.py`. | change the code format. |
| `http.ts` | `json()`, `errorJson()`, `guard()` helpers for terse, safe handlers. | change the error envelope. |

---

## `src/components/` — React UI (`"use client"`)

| File | Responsibility | ✎ Edit here to… |
|---|---|---|
| `StudentApp.tsx` | The whole student experience (~1k lines): login, question navigation, autosave with retry, progress, submit, review, practice-more, and **all anti-cheat handlers** (`BLOCK_MESSAGES`, `blockHandlers`, key/copy/paste blocking, toasts). | change the student UI or the copy/paste/anti-cheat rules. |
| `AdminApp.tsx` | The admin dashboard: login, roster, code generation, completion view. Targets a module via a **Module (slug)** text input (e.g. `week1`, `vibe-coding`) — not a numeric week. | change the admin UI. |
| `PromptView.tsx` | Markdown renderer for prompts: GFM tables + Python syntax highlighting. Exports `highlightPython`, `CodeBlock`, `markdownComponents`. **Non-copyable** by design. | change how question text/code is rendered. |
| `CodeAnswer.tsx` | Python code editor for coding answers (highlighting, Tab→4 spaces, auto-indent, paste blocked). | change the coding answer input. |
| `InputsBox.tsx` | The copyable inputs box for coding questions — renders the seed-time-generated Python and copies it raw. | change how copyable inputs look/behave. |

---

## Tests

Vitest, in `src/lib/*.test.ts` and `src/components/PromptView.test.tsx`. They
cover the security- and correctness-critical pieces: **selection, stripping,
answered-counting, cookies, prompt rendering.** Run `npm test`. Add a test
alongside any change to `selection.ts`, `strip.ts`, `answered.ts`, or
`cookies.ts`.

## Environment variables (set in Vercel + `.env.local`)

`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`,
`ADMIN_PASSWORD`. Exact descriptions in [`../.env.example`](../.env.example).
The service-role key is **server-only** — never expose it to the client.

## Deploy

```bash
cd web
vercel deploy                                   # preview
vercel alias set <new-url> dso576-quiz-demo.vercel.app   # re-point the stable alias (every time)
vercel deploy --prod                            # when you're ready for production
```
Make sure each module's `modules.app_link` matches the deployed URL (set via
`seed_questions.py --app-link` or the admin page) so feedback emails link
correctly.
