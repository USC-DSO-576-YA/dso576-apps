# Architecture

One Next.js 15.5.x + React 19 + TypeScript-strict app in `web/`, tested with
vitest, deployed as Vercel project `dso576`. Data lives in one Supabase
Postgres project reached exclusively through the service-role key (see
[DATA_MODEL.md](DATA_MODEL.md) for the RLS posture). The app is **fully
pseudonymous** — it stores and receives no student identity (§2, §4).

## 1. Layers in `web/src/lib/`

```
db.ts, http.ts, auth/            ← foundations
core/                            ← identity (handle/code spec), sections, accounts,
                                   pacific (Pacific-date helpers), maskCode, ratelimit,
                                   term (term-year config), instructors (instructor-id config)
quiz/  class/  setup/  hw/  me/  ← feature areas: import core/foundations, NEVER each other
src/app/** routes                ← thin; the ONLY place cross-area composition may happen
```

Rules (enforced statically by `web/src/lib/layers.test.ts`, which walks every
lib source file and resolves its imports):

1. Feature areas import only core + foundations — never each other.
2. `core/` never imports a feature area.
3. Foundations never import a feature area (`auth/` → `core/` is allowed:
   `requireStudent` returns a core `StudentIdentity`).

When a page needs data from several areas, the **route** composes it. The
canonical example is the office-hours dossier,
`web/src/app/api/admin/account/[id]/route.ts`, which pulls `lib/me`
(check-ins), `lib/quiz` (`listPastAttempts`), and `lib/class`
(`listStudentHistory` — includes the end-of-session reflections). The admin
accounts route does the same for the two participation columns
(`web/src/app/api/admin/accounts/assemble.ts`). (There is no `core/github` and
no repos join — per-student provisioning was deleted.)

### Components layer (`web/src/components/`)

Same discipline, enforced by `web/src/components/layers.test.ts`: the feature
dirs (`quiz/ class/ admin/ me/ hw/ setup/`) may import `shared/`, anything
outside components (`src/lib`, `src/content`, packages), and their own dir —
**never another feature dir**; `shared/` never imports a feature dir. UI used
by more than one area moves to `shared/` (e.g. `CheckinNudge`, `QuestionField`,
`format.ts`). The shared hooks inventory: `useApiGet` (all client GET loads,
through `lib/clientFetch.fetchRetry` so cold-start transients retry),
`useAccountAuth` (the one `/api/auth/me` read), `useServerClock` /
`useLiveCountdown` + `fmtRemaining` (the server-authoritative countdown), and
`useAntiCopy` / `blockSurfaceHandlers` (the anti-copy deterrent; per-area
messages/rules stay in `quiz/messages.ts` and `StudentLive.tsx`).

## 2. Auth & session — pseudonymous accounts

All in `web/src/lib/auth/` + `web/src/lib/core/identity.ts`. An account has
**two identifiers**, one public, one secret (plan §2.1):

- **Handle** — the pseudonym: `S-` + 6 chars of the 30-symbol unambiguous
  alphabet (`23456789ABCDEFGHJKMNPQRSTVWXYZ` — no `0/O/1/I/L/U`), e.g.
  `S-K4M7X2`. It is the account's name in **admin** (lists / monitor / dossier)
  and in every export, and the join key to the handle↔student record the
  instructor keeps OUTSIDE this repo. **Public, and shown to the student**
  (Peng, 2026-08-17, superseding the 2026-07-27 hide): it renders in the
  top-bar account menu, on `/me`, and on the setup signed-in pill — it is the
  student's name in this app, and they were emailed it with their code.
- **Access code** — the SECRET credential: 12 chars of the same alphabet
  (30¹² ≈ 5×10¹⁷), displayed `XXXX-XXXX-XXXX`. **Login only**; never in list
  payloads; **displayed NOWHERE in the app except** the admin console's
  masked-with-Reveal `CodeCell` (guarded, instructor-scoped). A student who
  needs their code uses their USC "DSO-576 Setup and Access Code" email (or asks for a re-send) or asks the
  instructor for a re-mint — the app never shows a student their code.

The alphabet, lengths, prefix, reserved preview handles, and every
normalization/classification test vector live in ONE cross-language fixture
`web/src/lib/core/fixtures/identifier-fixtures.json`, consumed by BOTH
`core/identity.test.ts` and the Python `scripts/identifiers.py` pytest — the TS
and Python minters cannot drift.

**Accounts are pre-assigned offline.** `scripts/provision_codes.py` mints them
on the USC laptop before term, as anonymous handle+code pairs (no roster is
read and no identity is stored); the emergency in-app Add
(Accounts tab) is the only other creation path. **There is no self-signup
route** — login is the only unauthenticated write surface.

**Cookies** (`auth/session.ts`, `auth/cookies.ts`):

- Payloads are HMAC-SHA256-signed JSON (`<base64url body>.<sig>`) keyed by
  `SESSION_SECRET` — no JWT dependency. `sign()` embeds an `exp` inside the
  signed payload, so expiry is tamper-proof; `verify()` uses constant-time
  comparison and rejects tampered/expired tokens. Any payload carrying a
  `kind` field is rejected as a session (guards against future tagged tokens).
- `dso_session` — student session, `{ access_code_id }` **and nothing else**
  (never the code, never the handle), TTL ~120 days (`SESSION_TTL_SECONDS`),
  `httpOnly`, `secure` in prod, `SameSite=Lax` (the accepted CSRF posture).
  `requireStudent(req)` verifies the cookie **and resolves against the DB every
  time** (`resolveStudentById`), so a revoked/re-minted code stops working
  immediately.
- `dso_admin` — instructor session, `{ scope: "all" | InstructorId }`, TTL 24h.
  `requireAdmin(req)` verifies signature + scope enum; no DB hit. The scope
  union and everything below derive from `core/instructors.ts`
  (`INSTRUCTOR_IDS = ["ps", "ya"]`) — the ONE place instructor ids are
  hardcoded in code.

**Admin credential mapping** (`checkAdminCredentials`, deterministic — no
password-only trial match; instructor rows derived from `INSTRUCTOR_IDS` →
`ADMIN_PASSWORD_<ID>`):

| Username | Password env | Scope |
|---|---|---|
| `admin` or blank | `ADMIN_PASSWORD` | `all` |
| `ps` | `ADMIN_PASSWORD_PS` | `ps` |
| `ya` | `ADMIN_PASSWORD_YA` | `ya` |

**Student sign-in** (`POST /api/auth/login`, body `{code}` — code ONLY):

- Normalization (the shared fixture spec, `classifyIdentifierInput`): trim,
  uppercase, strip spaces/dashes, tolerate a missing/doubled `S-` prefix, then
  **reject any character outside the alphabet** with guidance ("codes never
  contain 0, O, 1, I, L or U — check for a misread"). A length-12 entry is a
  code; a handle-shaped entry gets the "That looks like a handle, not a code —
  sign in with the 12-character access code from your USC email" message.
- Error space is enumeration-resistant: `ok` / `bad_code` / `rate_limited`.
  Unknown codes all return the SAME `bad_code`; there is no signal about
  whether a code ever existed.
- First successful login stamps `accounts.first_login_on` (a Pacific date, set
  once) — the "Never signed in" delivery-failure detector.
- `/api/auth/login` is rate-limited (`core/ratelimit.ts`: 20 hits / 10 s / IP,
  best-effort in-memory per warm isolate — a cheap burst blunter, not the
  primary defense).

There is **no `/api/auth/signup` route and no email+GitHub path** — both were
deleted with the identity era (the app never receives a name, email, or GitHub
username). Account creation is offline minting or the emergency admin Add only.

**`GET /api/auth/me`** returns handle + section + quiz label + the
`instructor_note` **text** (it's the student's own account, so the banner needs
the text, not just presence); the handle is rendered to the student (top-bar
account menu, `/me`, setup pill — 2026-08-17). **The app displays the access
code nowhere on the student surface** (Peng, 2026-07-27, still in force): the
closed top bar shows only "Logged in", and `/me`'s account card shows the
handle plus a reminder pointing students to their USC email for the code. The one and only place a raw code is ever
shown is the admin console's masked-with-Reveal `CodeCell`. There is no
own-code endpoint on the student surface at all.

## 3. Route map

Student pages: `/`, `/quiz`, `/class`, `/hw` (+ `/homework` alias),
`/calendar`, `/me` (home: account card → check-in → week reminder → history),
`/setup`, `/setup/[os]`, `/help`, plus a custom 404
(`web/src/app/not-found.tsx`). There is no `/profile`. Admin pages: `/admin`,
`/admin/account/[id]`. The signed-out landing at `/` is resolved by
`resolveLandingPath(getLandingMode())` (`lib/core/settings.ts`): the global
`app_settings.landing_mode` knob is `"auto"` (the default) → the phased date
window `SETUP_LANDING_UNTIL_ISO` in `lib/core/term.ts` (`/setup` through week 1,
`/hw` from week 2), or `"setup"`/`"hw"` to force one — toggled from the admin
Overview tab (`POST /api/admin/settings/landing`, any admin scope; a benign
identity-free global). This is Peng's 2026-07-27 amendment of plan §4.8,
recreating the old enrollment-phase landing with a date window plus an admin
override, in place of the deleted `enrollment_open` flag. `/setup` itself is
fully public and code-optional (finish the whole pathway — including cloning the
public setup TEST repo to prove the toolchain — without an access code; sign-in
is offered, never required). Signed-in students land on `/hw`, instructors on
`/admin`.

Every API route's first line is a guard (`requireStudent` / `requireAdmin`),
wrapped in `guard()` from `lib/http.ts` which maps `HttpError` → JSON errors.

**The response envelope (invariant).** Every JSON API answers in one shape:
success bodies are `{ ok: true, … }`; failures are `{ error: "code" }` (plus
an optional human `message`) with a non-2xx status. Client components load GET
endpoints only through the shared hooks in `web/src/components/shared/` —
`useApiGet` (one implementation of loading/error/retry + the ok-check; a 2xx
without `ok: true` is rejected as `bad_envelope`; requests go through
`web/src/lib/clientFetch.ts` `fetchRetry`, so cold-start/platform transients
are retried before an error surfaces) and `useAccountAuth` (the one
reading of `GET /api/auth/me`; 401 = signed out, a state, not an error).
Mutations stay hand-written in their components. New routes must return the
envelope; new client loads must use the hooks.

**Auth** — `POST/DELETE /api/auth/login` (code only) ·
`GET /api/auth/me` ·
`POST /api/auth/admin/login|logout` · `GET /api/auth/admin/me` ·
`GET /api/sections` (public section list for admin pickers — no signup form).
There is no `signup` route.

**Student** —
`/api/quiz/attempt|response|commit|evaluation|download` · `GET /api/quiz/history` ·
`GET /api/class/live` · `POST /api/class/submit` · `GET /api/class/my-submission` ·
`GET /api/class/history` · `GET /api/hw` · `GET /api/calendar` ·
`POST /api/me/checkin`. (No profile route; no `setup/provision` route — clone
distribution is static, not per-student.)

**Admin** (scope-enforced, see §4) —
`GET /api/admin/class/state` · `POST /api/admin/class/open|extend|close`
(open carries the **warm-up toggle** → `icw_sessions.is_warmup`) ·
`GET /api/admin/class/sessions|submissions|export` ·
`GET /api/admin/class/projector` (anonymous tally for `/admin/projector`) ·
`GET/POST/PATCH/DELETE /api/admin/class/questions` (+ `/import`) ·
`GET /api/admin/quiz/status` · `POST /api/admin/quiz/set` ·
`GET/PATCH /api/admin/hw` · `POST /api/admin/hw/copy` ·
`GET /api/admin/accounts` · `POST /api/admin/accounts` (emergency Add) ·
`PATCH /api/admin/accounts/[id]` (section move / instructor-note / redact) ·
`POST /api/admin/accounts/code/reveal|remint` ·
`DELETE /api/admin/accounts/[id]` (drop — refuses preview accounts) ·
`GET /api/admin/accounts/export` (at-risk CSV) ·
`GET /api/admin/overview` · `GET /api/admin/account/[id]` (dossier).

**Quiz advance** happens two ways, both through the `setSectionQuiz` choke
point (conditional UPDATE — concurrent-safe; one `quiz_change_log` row per
real change):

- **Lazy self-heal (primary)** — INVARIANT: *every student read that resolves
  the active module/week runs `healSectionQuiz` (`lib/quiz/advance.ts`)
  first*. That is exactly three routes — `GET /api/quiz/attempt`, `GET
  /api/hw` (the homework week IS the section's current quiz), and `GET
  /api/auth/me` (fetched on every page via `useAccountAuth`; drives the
  top-bar quiz label and /me's week reminder) — so any week-referring surface
  a student opens triggers the check, and because they all move the ONE
  shared `sections.current_module_id` pointer, one trigger fixes every view.
  (`/calendar` is date-computed and `/class` is session-driven — neither
  reads the module pointer, so neither heals.) A behind-schedule section is
  advanced right there, forward-only (trigger `'heal'`). Exists because
  Vercel Hobby cron precision is ±59 min, so a class-aligned cron fire can
  land before class start and not again until after class ends. Preview
  identities never heal (their module is pinned by the Preview control); a
  pinned module is never overridden; a heal failure never breaks the read.
- **Cron (backstop)** — `GET /api/cron/advance-sections`, the ONLY cron
  (class-aligned daily fires in `web/vercel.json`), covers sections nobody
  opens. Fail-closed: requires `Authorization: Bearer $CRON_SECRET`; an unset
  secret in production rejects rather than opening the endpoint. Forward-only
  and idempotent (extra fires are harmless); records a `cron_health`
  heartbeat — `"ok"` on success, `"error"` + message on a failed run.

There is no repo-provisioning cron and no provisioning at all — each week has
ONE shared `hw_weeks.clone_repo` students clone (see
[OPERATIONS.md](OPERATIONS.md) §3). The GitHub public→private flip and org
invites are run offline (a `gh` CLI block on the laptop — OPERATIONS §9),
never by the app. Each week may also carry a validated, student-facing
`hw_weeks.gradescope_url`; `/hw` renders it as the submission action in the
deadline panel and omits the action when the field is NULL.

## 4. Invariants (do not break these)

- **The rubric never leaves the server; answer keys are reveal-only.**
  `web/src/lib/quiz/strip.ts` defines two tiers: `NEVER_CLIENT = ["rubric"]`
  (never in any payload — the defensive `assertNoNeverClient()` walk runs on
  outbound quiz payloads and the dossier) and `REVEAL_ONLY = ["answer_key"]`
  (the whole per-part key material — correct ids, accepts, model answers,
  explanations — hidden before commit, returned only inside a committed
  item's reveal). Three guards: `assertStudentSafeParts()`
  (`web/src/lib/quiz/parts.ts`) allowlist-walks the stored `parts` column on
  every read (seeder-residue defense — the authoring format nests keys
  inside parts and the seeder splits them out); `toClientQuestion()` rebuilds
  each part through the registry's `clientConfig`, which cannot even receive
  a `PartKey`; and `assertNoPreCommitLeaks()` bans key material
  (`answer_key`, `correct`, `model_answer`, `blanks`, `accept`, …) from
  every pre-commit item payload, wired next to `assertNoNeverClient` in the
  student routes.
- **The reveal renders stored grades, never re-grades.** `buildReveal()`
  reads the commit-time `part_correct` marks; a later `answer_key` revision
  re-grades committed auto parts in the seeder's transaction, so stored
  grades and displayed marks can never disagree.
- **Per-kind quiz behavior is data-driven from ONE registry** —
  `PART_KINDS` in `web/src/lib/quiz/parts.ts` (parseAnswer, the isAnswered
  commit gate, `grade` presence = auto-graded, clientConfig, renderMd,
  reveal per kind). `strip.ts`, `attempt.ts`, `selection.ts`, `download.ts`,
  and the shared part components dispatch through it — a new kind adds a
  registry entry + a component, never another switch.
- **In-class instructor fields are stripped for students.**
  `web/src/lib/class/strip.ts`: `assertNoInstructorFields()` walks every
  outbound payload carrying question data and throws if an MCQ
  `correct_choice` would leak.
- **Scope enforcement pattern**: `requireAdmin` first line, then
  `canActOnSection(scope, sectionId)` / `scopedSections` from
  `core/sections.ts` **before any read or write** — `ps`/`ya` touch only their
  own sections; `all` touches everything. Reads keyed by a client-supplied id
  (e.g. session submissions) scope-check the id's own section so ids can't be
  guessed across instructors.
- **Auth endpoints are rate-limited with uniform errors** (§2).
- **The layer test** (`lib/layers.test.ts`) must stay green — cross-area needs
  go in routes, not in lib imports.
- **Raw access codes never appear in list payloads** (the accounts list sends
  code *presence*; reveal is a separate per-account POST). The session cookie
  carries only the `access_code_id`, never the code or the handle. Enforced by
  `access-code-exposure.test.ts` (SANCTIONED-set allowlist).
- **`loadRealSections()` is real-only on purpose** — the cron auto-advance
  loops it, and any non-real section (`is_real=false`) must never be
  auto-advanced.
- **Instructor ids and term dates are configured ONCE** — `core/instructors.ts`
  (`INSTRUCTOR_IDS`: scope union, login mapping, preview owners) and
  `core/term.ts` (`TERM_FALL_YEAR`, `TERM_START_ISO`: calendar year inference).
  Never hardcode `'ps'`/`'ya'` or a term year elsewhere; `core/term.test.ts`
  fails if the quiz fallback `SCHEDULE` lags a term.ts bump.

### Pseudonymity invariants (FERPA plan §7 — enforced structurally)

The **enforced table set** is the inbound-FK closure of `accounts` ∪
`{eval_cache}` (`scripts/deident_tables.py` — the ONE shared helper used by
both `check_deident.py` and `purge_term.py`; the outbound parents
`sections`/`modules`/`icw_sessions` are deliberately excluded and keep their
timestamps).

- **No identity columns.** No `name%`/`email%`/`github%`/`usc%` column on any
  base table (allowlist: `instructors.*`, `cron_health.name`). The app never
  receives identity fields — no route accepts a name/email/GitHub username; a
  `web/src` grep test bans identity fields outside an allowlist. Checked by
  `scripts/check_deident.py` + the web identity-sweep test.
- **No time-of-day on account-linked rows.** Every row in the enforced set
  stores at most a Pacific DATE (`core/pacific.ts` helpers). `icw_sessions`,
  `cron_health`, `quiz_change_log`, and content rows keep clock time **by
  design** (they are instructor/system rows, outside the set). Serialization
  guards additionally ban any ISO time-of-day pattern from account-linked API
  payloads and CSV/MD exports (catches jsonb-hidden timestamps).
- **`export_responses` column allowlist** — the view's column list equals an
  explicit allowlist (asserted by `check_deident.py`); a leaked
  name/email/`committed_at` would show up there.
- **Codes never in list payloads** (above) **and never displayed on the student
  surface** (admin `CodeCell` Reveal only). **Handles DO render on the student
  surface** (2026-08-17): the top-bar account menu, the `/me` account card and
  the setup signed-in indicator — the handle is the student's name in this app,
  emailed to them with their code, and the surface they use to confirm which
  account they are in. **The handle/code spec has a single
  source of truth** — the shared fixture
  `web/src/lib/core/fixtures/identifier-fixtures.json`, consumed by
  `core/identity.ts` (TS) and `scripts/identifiers.py` (Python).
- **Redaction = content-clear, never row-delete.** PII remediation blanks the
  check-in `message` / the `icw_submissions.responses` jsonb / the open-part
  answer while keeping the row and its `submitted`/committed flags — so
  redaction never costs participation credit. (Clear-answer additionally
  deletes the `eval_cache` row by hash and drops the AI feedback.)
- **Warm-up sessions are excluded from participation on BOTH sides** —
  `icw_sessions.is_warmup` rows count toward neither the held count nor the
  submission count (`participation.ts`, the accounts/at-risk export,
  `pull_responses.py --participation`, and the ANALYTICS formula). Session 1
  runs as a warm-up so codeless students aren't penalized.

## 5. Design system

Plain global CSS, no Tailwind. `web/src/styles/` loads in order:
`tokens.css` (USC palette, type scale, `--gold-ink` is the only legal text
color on gold) → `base.css` (reset + text utilities `.muted .small .error
.good`) → `chrome.css` (top bar) → `components.css` (shared blocks incl. the
`.work-area` card look) → one scoped file per area (`.quiz-area`,
`.class-area`, `.hw-area`, `.me-area`, `.setup-area`/`.help-area`,
`.admin-area`). Inter (body) + Fraunces (headings); light theme only; gold is
never text on white. Accessibility: gold-on-cardinal focus rings,
reduced-motion kill-switch, skip-to-content, 44px touch targets, aria-live on
save/countdown indicators.

`/hw` carries the first **course field-manual** route treatment under its
additional `.hw-page` scope: a wider assignment/deadline grid, border-led
sections, compact sans headings, and low-depth surfaces. Keep those prototype
rules page-scoped until the other routes are reviewed; `.hw-area` also wraps
`/calendar`. Homework Markdown deliberately does **not** reuse quiz
`.qcontent`, because that class is an anti-copy question surface
(`user-select: none`) with dark-ground inline-code colors.

The shared `TopBar` now uses a white institutional masthead with a cardinal top
rule, split USC/course wordmark, squared session controls, and a cardinal
active-route underline. Navigation targets, session behavior, and the mobile
two-row arrangement remain unchanged.

## 6. LLM feedback

All knobs are version-controlled in `web/src/lib/quiz/llm-config.ts` (ordered
OpenRouter fallback `models` list, temperature 0, reasoning disabled, hard
timeout); the only secret is `OPENROUTER_API_KEY`. Output is plain-text
feedback, no JSON, no grade. Every slug in the list is validated against
OpenRouter's `/models` by a (key-gated, skipped-by-default) unit test. Served
model recorded per item in `attempt_items.ai_model`; identical open-part
answer sets dedupe through `eval_cache`, keyed by `openAnswersHash`
(successes only — a failure is never cached; auto-only questions never call
the LLM at all).

Failure + retry story: a failed grade is stored in `ai_evaluation` as
`{error:true, message, attempts, prompt_version}` — server-only diagnostics;
the reveal maps any error marker to `eval_status:"failed"` and never forwards
the body (strip.ts, tested). The marker carries **no `at` timestamp** (dropped
by the timestamp policy — plan §2.5/§4.6; retry keys off the attempt count, not
stored clock time). Retries are self-healing: the GET evaluation poll
auto-retries a failure while `attempts < 3` (OpenRouter routes across providers,
so transient errors usually clear), using
a guarded conditional UPDATE to clear the marker so only one concurrent poller
re-runs the grade; the student "Try again" button retries unconditionally and
carries the attempts count forward. Instructors can FORCE a re-grade of any
committed open-part (text/code) answer (even a successful one) from the
dossier's "Re-evaluate" button → `POST /api/admin/quiz/evaluate`, which deletes the
`eval_cache` row for that (question, answer) and re-runs the model.
