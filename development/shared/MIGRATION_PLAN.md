# DSO-576 Apps — Multi-Instructor Migration Plan

> **HISTORICAL — v7 draft, never fully built.** Superseded by
> `CONSOLIDATION_PLAN.md`, then `FERPA_DEIDENT_PLAN.md`. `enrollment_open`,
> roster import, and roster-authoritative reconciliation do NOT exist in the
> current system; accounts are anonymous handle+code pairs (2026-08-17).

**Original status (historical):** DRAFT v7 (round-2 model work + round-3/4 user feedback incorporated:
auto-email is OUT — access codes are shown on screen, reminders are a DB export, and
the cron paper trail is a DB audit log; plus a two-phase enrollment lifecycle with a
per-section `enrollment_open` flag, roster-authoritative reconciliation, and a
symmetric round-trip export/import. The v5/v6 Resend email design is reversed and
removed. Pending user approval gate.)
**Author:** Claude, 2026-06-30
**Goal:** Evolve the three DSO-576 apps from a single-instructor (Peng Shi) design
to a multi-instructor one so a second instructor, **Yegane Ali Mohammadi**, can run
her own sections end-to-end alongside Peng's, sharing one codebase + one Supabase
project.

---

## 0. Locked decisions (user-approved 2026-06-30)

1. **Cross-app login = token hand-off via nav link.** Both apps are on
   `*.vercel.app` (a public-suffix domain) so a shared cookie is impossible.
   Instead, the top-nav link from app A carries a short-lived signed token that
   auto-signs the student into app B. `SESSION_SECRET` is already identical across
   apps, so each can verify the other's token.
2. **GitHub orgs = rename both to initials.** Rename existing
   `USC-DSO-576-Shi` → `USC-DSO-576-PS`; create new `USC-DSO-576-YA`. Peng
   owns/creates both, so one provisioning PAT covers both. Low risk now: the term
   starts 2026-08-24, so there are few/no student repos to relocate yet. **The
   rename + the new-org creation are GitHub web-UI steps** (not scriptable via API /
   `gh` for free orgs); everything downstream (template repo, invites, membership) is
   `gh`/PAT-scriptable — see §8 step 2 and §3.1 (D9).
3. **Admin = username + password with a super-admin.** Each instructor authenticates
   with `username + password`. The cookie carries a **scope** (`'all'` or an
   `instructor_id`). The legacy `ADMIN_PASSWORD` is a **super-admin** (scope `'all'`:
   sees/controls *both* instructors' sections + all data — this is what Peng uses);
   `ADMIN_PASSWORD_YA` scopes to Yegane's sections only; an optional
   `ADMIN_PASSWORD_PS` scopes to Peng's. Per-instructor scoping matters because Peng's
   Mon/Wed 12:30 section and one of Yegane's meet at the same time. See §2.1/§3.2/§6.

---

## 1. The instructors & sections (the real-world data)

| Instructor | id | Section | section_id | Days | Start time | Section # |
|---|---|---|---|---|---|---|
| Peng Shi | `ps` | existing | `mon_wed` | Mon/Wed | 12:30 pm | 16314 |
| Peng Shi | `ps` | existing | `tue_thu` | Tue/Thu | 9:30 am | 16313 |
| Yegane Ali Mohammadi | `ya` | new | `ya_a` | Mon/Wed | 11:00 am | 16315 |
| Yegane Ali Mohammadi | `ya` | new | `ya_b` | Mon/Wed | 12:30 pm | 16316 |
| Yegane Ali Mohammadi | `ya` | new | `ya_c` | Mon/Wed | 2:00 pm | 16317 |
| — | — | debug | `debug` | — | — | — |

Yegane's three sections meet on the same Mon/Wed days as Peng's Mon/Wed section, so
her schedule is **seeded as a copy** of Peng's Mon/Wed dates — but it is **her own,
independently editable schedule** (decoupled by design, D3). The schedule table is
keyed per `(instructor_id, meeting_days)`: three tracks exist —
`(ps, mon_wed)`, `(ps, tue_thu)`, `(ya, mon_wed)` — and a section resolves its
schedule by **its own** `instructor_id` + `meeting_days`. Each section's switch
timestamp is *computed* at read time as `quiz_date @ section.meeting_time`
(e.g. `2026-08-31` + `11:00` → `2026-08-31T11:00`, DST-safe Pacific wall-clock).
This means Yegane **does** carry her own schedule rows by design (13 of them,
3 tracks × 13 ≈ 39 rows total) — accepted as the cost of giving her an editable
schedule decoupled from Peng's, even though the two currently share a university
calendar. Adding another section **on an existing instructor's pattern** is pure
data — `instructor_id` + `meeting_days` + `meeting_time` — reusing that
instructor's existing track (see §2.3, §4).

A section on a *genuinely new* meeting pattern (e.g. a future Friday section) is
**not** pure data: it additionally needs a `MeetingDays` union member (code) and a
new `quiz_schedule` track for that `(instructor_id, meeting_days)` in the data files
(see "Type-strategy" below and §2.3, §4). The fully-data-driven alternative — drop
the compile-time `MeetingDays` union, treat `meeting_days` as runtime data, and move
exhaustiveness to a test ("every real section's `meeting_days` has schedule
rows") — is the more honest realization of the "meaning moves to columns" thesis,
but is deferred: this term has exactly two patterns and the closed union buys
compile-time safety for free. Recorded so the §1 promise is not read as covering
the new-pattern case.

**Key id decision:** keep the existing `mon_wed` / `tue_thu` section ids unchanged
(they are FK targets of `students.section_id`, etc. — renaming PKs is a needless
data migration). They are grandfathered semantic ids and fine to keep. Section ids
become **opaque strings** going forward; meaning moves entirely to the new
`instructor_id` + `meeting_days` + `meeting_time` columns. The **new** ids
therefore encode nothing — they are surrogate keys (`ya_a` / `ya_b` / `ya_c`), not
`ya_mw_1100`-style ids that would re-embed instructor + days + *time* in the PK.
That matters because `meeting_time` is a **mutable** attribute living in its own
column: an id that baked in `1100` would become a lie the moment a section's time
changed, and fixing it would force exactly the PK rename we are avoiding.

**Type-strategy consequence (read before §3).** Today `RealSectionId =
"mon_wed" | "tue_thu"` is a *compile-time* union doing two jobs at once: it
enumerates which sections exist **and** keys the schedule. Those jobs now split:

- **Which sections exist → runtime data.** Section ids become `string`; the list
  comes from the DB (`is_real=true`) via a `loadRealSections()` helper. The
  `REAL_SECTIONS` constant and the `RealSectionId` *section-id* union go away.

  **`loadRealSections()` — home, contract, and how it is shared (resolves the v3
  gap where this linchpin had no defined location or shape).** It lives in the
  **quiz app** (the owner of `instructors`/`sections`), as
  `practice_quiz_demo/web/src/lib/sections.ts`, reading the DB with the service
  role:

  ```ts
  loadRealSections(): Promise<RealSection[]>
  // RealSection = {
  //   id: string; label: string;
  //   instructor_id: string | null;          // null = shared (e.g. debug)
  //   instructor_name: string | null;
  //   github_org: string | null;             // joined from instructors
  //   meeting_days: MeetingDays | null;       // null for shared/debug
  //   meeting_time: string | null;            // 'HH:MM' Pacific
  // }
  ```

  The quiz app's own call sites (`schedule-db.ts`, `admin.ts`, the roster route)
  import this lib directly. **Cross-app consumers do NOT copy it** — the quiz app
  exposes it over HTTP as `GET /api/sections`, and the in-class app + setup site
  fetch that endpoint (see §3.4: read-shared core moves to an HTTP boundary, not a
  fourth copied module). One home, one contract, one wire shape.
- **Which calendar applies → a small closed union `MeetingDays = "mon_wed" |
  "tue_thu"`.** This still keys `Record<MeetingDays, …>` with compile-time
  exhaustiveness, so the schedule logic keeps its type safety without pretending
  to enumerate sections. Every section maps to exactly one `MeetingDays` via its
  `meeting_days` column.

§3.1/§3.2/§8 enumerate the call sites this touches; none may silently lose
exhaustiveness or fall back to a missing constant.

---

## 2. Data model — introduce instructors, make sections first-class & shared

The unifying idea: **`instructors`, `sections`, `students`, `access_codes` become
a shared "core" that all three apps may READ.** The quiz app remains their owner /
writer (plus the setup site writes `students`). The in-class app stops keeping a
separate roster and joins this core. This is a deliberate, documented relaxation
of the current "never touch another app's tables" rule (see §7, SHARED.md update).

### 2.1 New table: `instructors` (owned by quiz app schema)

```sql
create table if not exists instructors (
  id              text primary key,        -- 'ps' | 'ya'
  name            text not null,           -- 'Peng Shi' | 'Yegane Ali Mohammadi'
  email           text,
  github_org      text not null,           -- 'USC-DSO-576-PS' | 'USC-DSO-576-YA'
  sort_order      int  not null default 0,
  created_at      timestamptz not null default now()
);
```
Seed: `('ps','Peng Shi','pengshi@usc.edu','USC-DSO-576-PS',0)`,
`('ya','Yegane Ali Mohammadi',yalimoha@usc.edu,'USC-DSO-576-YA',1)`.

Identity (`email`, `section_number`) is **synced from the checked-in data files**
(§4, D4), not hand-edited in the migration. The seed below documents the row shape,
but the live source of truth is `practice_quiz_demo/data/instructors.json` run
through the sync script — nobody hand-edits the DB.

**Idempotency that actually corrects values (O2).** The upsert uses
`on conflict (id) do update set` for the **mutable attribute** columns only, leaving
identity (`id`) untouched, so a later data-file edit (e.g. a corrected
`section_number`) genuinely backfills the row on re-sync rather than no-op'ing:

```sql
insert into instructors (id,name,email,github_org,sort_order) values
  ('ps','Peng Shi','pengshi@usc.edu','USC-DSO-576-PS',0),
  ('ya','Yegane Ali Mohammadi','yalimoha@usc.edu','USC-DSO-576-YA',1)
on conflict (id) do update set
  name=excluded.name, email=excluded.email,
  github_org=excluded.github_org, sort_order=excluded.sort_order;
```

This way "correct O2 data = edit the data file + re-sync" genuinely updates the rows
(§4/§8). The same pattern applies to the section attribute columns in §2.2.

**Admin login scheme (one scheme, decided): username + password with a super-admin
scope (D2).** The login reads `{ username, password }`; the cookie carries a
**scope**, which is either `'all'` (super-admin) or a specific `instructor_id`:

- **Legacy `ADMIN_PASSWORD`** — username `admin` (or empty username) → scope =
  **`'all'`**. This is the **super-admin**: it sees/controls **both** instructors'
  sections and all data. **This is what Peng uses.** *Legacy `ADMIN_PASSWORD` is a
  super-admin login that sees both instructors' sections and all such info.*
- **`ADMIN_PASSWORD_YA`** — username `ya` → scope = **`'ya'`** (only her sections +
  the shared/NULL bucket).
- **`ADMIN_PASSWORD_PS`** — username `ps` → scope = **`'ps'`**, **optional**: Peng may
  just use the super-admin login instead, so `PS` is kept as an optional convenience,
  not required.

The username maps deterministically to the scope — no password-only trial-matching
(ambiguous on equal passwords, timing-leaky). See §3.2 for the route, cookie, and
scope-helper changes.

**Where the password lives (near-term):** env vars (`ADMIN_PASSWORD`,
`ADMIN_PASSWORD_YA`, optional `ADMIN_PASSWORD_PS`), compared with the existing
`safeEqual` (HMAC) — matches the current model and adds no crypto dependency
mid-migration.

**Recommended end-state (deferred, O7):** move per-instructor secrets onto the row as
a `password_hash` (argon2/bcrypt) — a hash is not a recoverable secret, so it
satisfies "no plaintext in the DB" while making instructors *fully* data-driven
(adding instructor #3 becomes a row insert instead of an env-var + redeploy). The
super-admin `ADMIN_PASSWORD` env can stay as the break-glass `'all'` login. Not done
now only to avoid introducing a hashing dependency mid-migration; the
username+password route is designed so swapping env lookup for a row hash later is a
one-function change.

### 2.2 Extend `sections`

```sql
alter table sections add column if not exists instructor_id text references instructors(id);
alter table sections add column if not exists meeting_days   text;  -- 'mon_wed' | 'tue_thu' — keys quiz_schedule with instructor_id (§2.3)
alter table sections add column if not exists meeting_time   text;  -- '11:00' Pacific start (HH:MM)
alter table sections add column if not exists section_number text;  -- '16314' (USC section number, not a student ID)
alter table sections add column if not exists enrollment_open boolean not null default true;  -- §3.1b enrollment gate; live-toggled per section
-- backfill existing:
update sections set instructor_id='ps', meeting_days='mon_wed', meeting_time='12:30', section_number='16314' where id='mon_wed';
update sections set instructor_id='ps', meeting_days='tue_thu', meeting_time='09:30', section_number='16313' where id='tue_thu';
-- seed Yegane's three (is_real=true, current_module_id starts null). ids are
-- opaque surrogates (§1); day/time live in the columns, NOT baked into the id or
-- the label. `label` is a name only (no time string — see note below):
insert into sections (id,label,is_real,instructor_id,meeting_days,meeting_time,section_number) values
  ('ya_a','Yegane — Section A',true,'ya','mon_wed','11:00','16315'),
  ('ya_b','Yegane — Section B',true,'ya','mon_wed','12:30','16316'),
  ('ya_c','Yegane — Section C',true,'ya','mon_wed','14:00','16317')
on conflict (id) do update set
  label=excluded.label, is_real=excluded.is_real, instructor_id=excluded.instructor_id,
  meeting_days=excluded.meeting_days, meeting_time=excluded.meeting_time,
  section_number=excluded.section_number;
-- (do update, not do nothing, so a later section_number/label correction re-applies; §2.1.
--  section_number IS in both the insert values and the do-update-set, so O2's
--  "corrected section_number re-applies on re-sync" holds for this seed too.)
-- NOTE: section identity/attributes are synced from data/sections.json (§4); the
-- migration documents the shape, the data file is the source of truth — the sync
-- script (§4) is the live owner of section_number, and this seed agrees with it.
-- enrollment_open is the ONE exception: it is RUNTIME state (live-toggled by the
-- per-instructor admin, §3.1b/§3.2), so by default the upsert sets it only on INSERT
-- (default true) and NOT in the do-update-set — a re-sync must not silently reopen a
-- section the instructor closed. The round-trip export/import (§4/E5) DOES carry it so
-- an offline bulk edit applies. Both behaviors come from ONE shared upsert function
-- gated by an explicit parameter `write_enrollment_open: bool`: seed_core.py calls it
-- with `write_enrollment_open=False` (enrollment_open excluded from do-update-set);
-- import_core.py calls it with `write_enrollment_open=True` (enrollment_open included).
-- The divergence is intentional and testable — see §2.2 prose below and §4.
```

**Don't bake the meeting time into `label`.** `meeting_time` is now the single
source for a section's time (edited in `data/sections.json` and synced, §4). If
`label` also embedded the time (`'Mon/Wed 11:00–12:20'`), editing `meeting_time`
would leave the label showing the old time — exactly the redundant-source drift this
plan eliminates. So `label` is a name/room only; the human-facing "Mon/Wed 11:00"
display string is **rendered from `meeting_days` + `meeting_time` at read time** (a
small formatter shared with `AccountLink`'s option labels and the CSV `cohort` value,
§2.4). If a denormalized label is ever truly required, the sync step must recompute
it from `meeting_time` so the two cannot diverge.

**`debug` is the shared/cross-instructor section, keyed by `instructor_id IS NULL`
(not by `is_real`).** The backfill above touches only `mon_wed` / `tue_thu`, so
`sections.id='debug'` keeps `instructor_id` NULL. The per-instructor admin scoping
(§3.2/§3.3) keys the shared-scope union on **`instructor_id IS NULL`** — *that* is
the signal for "shared across instructors," and it is what `debug` actually carries.
We deliberately do **not** key it on `is_real=false`: ownership and real-vs-synthetic
are orthogonal (a future synthetic section could belong to one instructor; a real
section temporarily without an owner should still be catchable), and overloading
`is_real` would foreclose both. The scope helper (§3.2, D2) is thus: **super-admin
(`scope==='all'`) → every section**; otherwise →
`{ sections where instructor_id = scope } ∪ { instructor_id IS NULL }`. Without the
shared bucket, a scoped instructor could not see/open/close anything on `debug` and
rows parked there (§2.4) would be invisible to them.

### 2.3 Schedule: a decoupled per-instructor `quiz_schedule` (D3)

The v1 `quiz_schedule` stored a full `advance_at` timestamp **per section**. The user
wants Yegane to own an **editable quiz schedule decoupled from Peng's** — even though
her sections currently meet the same days and share the university calendar. So we
**re-key** the schedule per `(instructor_id, meeting_days)`, date-only, and compute
the per-section timestamp at read:

```sql
create table if not exists quiz_schedule (
  instructor_id text not null,
  meeting_days  text not null,   -- 'mon_wed' | 'tue_thu'
  quiz_number   int  not null,
  quiz_date     date not null,   -- date the quiz goes live; time computed @ section.meeting_time
  primary key (instructor_id, meeting_days, quiz_number)
);
```

This **re-keyed table is the single schedule table.** It replaces *both* the v1
per-section `advance_at` `quiz_schedule` shape **and** the v4 per-pattern
`quiz_calendar` table — drop both of those entirely; do not leave either in
`schema.sql` (two authoritative-looking schedule sources is exactly the drift this
plan removes).

**Concrete fate of the already-committed v1 artifacts (don't leave invalid SQL
behind).** Two files currently encode the old `(section_id, quiz_number,
advance_at)` shape and must be reconciled, not just "the shape dropped in the
abstract":
- **`db/schema.sql:215-220`** (the `create table quiz_schedule` block) is **edited
  in place to the new `(instructor_id, meeting_days, quiz_number, quiz_date)`
  shape** (§2.3 DDL). schema.sql describes the *current* desired schema, so it must
  show the re-keyed table, never the old one.
- **`db/migrations/202606_quiz_schedule.sql`** does
  `insert ... (section_id, quiz_number, advance_at) ... on conflict (section_id,
  quiz_number)`. Once the re-key migration drops those columns, **that INSERT is
  invalid SQL** — replaying all migrations against a re-keyed DB (or any
  replay-everything tool) errors. Resolution: the new
  `2026XX_multi_instructor.sql` (§8 step 1) **runs after `202606` and is the
  authority**; `202606` is kept only for fresh-DB ordering. To keep a full replay
  valid we **neutralize `202606`** — convert its body to a guarded no-op (e.g. wrap
  the legacy seed in `do $$ begin if exists (select 1 from information_schema.columns
  where table_name='quiz_schedule' and column_name='advance_at') then ... end if;
  end $$;`, so it only runs while the old columns still exist) **or** replace its
  seed with the re-keyed shape. Either way: **`202606` must not be replayed as-is
  post-rekey** — document this in the migration header.

- **Three tracks:** `(ps, mon_wed)`, `(ps, tue_thu)`, `(ya, mon_wed)` — **39 rows
  total** (13 each). Accepted as the cost of decoupling (D3).
- **A section resolves its schedule by `(its instructor_id, its meeting_days)`.**
  Yegane's three sections all carry `(ya, mon_wed)` and differ only by
  `meeting_time` (11:00 / 12:30 / 14:00).
- **Yegane's track is SEEDED as a copy of Peng's `mon_wed` dates** initially, but is
  **independent / editable** thereafter — a change to her dates does not touch
  Peng's, and vice versa.
- **`advance_at` is derived, never stored:** for a section,
  `advance_at = quiz_schedule.quiz_date @ section.meeting_time` as a DST-safe Pacific
  wall-clock string (`"YYYY-MM-DD" + "T" + "HH:MM"`), preserving the existing
  lexicographic compare in `resolveActiveQuiz`/`resolveActiveQuizFromEntries`.
- **Editable, not immutable (D6).** Dates are **not** immutable-after-seed. Editing
  happens via the checked-in data file + sync script (§4, D4): edit
  `data/quiz_schedule.csv` → run the sync → DB upserted. Peng's schedule can
  stay stable; Yegane's is independently editable. **Nobody hand-edits the DB.** The
  admin UI MAY show the schedule **read-only** (view current); there is no in-app
  date editor.
- **Seeded by sync, idempotent.** The sync script (§4) UPSERTs each row
  `(instructor_id, meeting_days, quiz_number, quiz_date)` with
  `on conflict (instructor_id, meeting_days, quiz_number) do update set
  quiz_date=excluded.quiz_date` (so a corrected date in the data file re-applies).
- **Consistency guard (no immutability claim, D6).** The drift guard is now a simple
  **data-file ↔ what-got-seeded** consistency check: assert the rows the sync would
  write match the rows in `data/quiz_schedule.csv`. The data file is THE literal
  source the guard compares against, so it must contain **all 39 rows explicitly**
  (the three tracks `(ps,mon_wed)`, `(ps,tue_thu)`, `(ya,mon_wed)`, 13 each); the
  sync does **not** synthesize Yegane's 13 at runtime. The "seeded as a copy of
  Peng's `mon_wed`" step (above) is a **one-time authoring action** that materializes
  ya's rows *into the file*, after which they are hand-edited like any other row. If
  the file held only Peng's 26 and the sync auto-copied, file (26) and DB (39) would
  never match and the guard would always fail — so the copy is an edit to the file,
  not behavior in the sync.
- **Which `schedule.test.ts` block actually changes (the live one, not the
  skip-guarded one).** Two drift checks exist in `schedule.test.ts` today, and they
  are **not** equally live:
  - The `build_syllabi.py SECTIONS` cross-check (`schedule.test.ts:52-75/…`) is
    **already a `describe.skipIf(!SYLLABUS_BUILD_PY)` no-op** after commit 8534287
    (the sibling content repo isn't checked out in CI), so it currently enforces
    nothing. Earlier drafts overstated it as a live coupling; it is removed as dead
    cross-repo code (D7), but removing it changes no running behavior.
  - The check that **actually runs every test pass** is *"migration seed matches the
    code SCHEDULE"* (`schedule.test.ts:136-159`), which reads
    `db/migrations/202606_quiz_schedule.sql` and regex-matches
    `('mon_wed'|'tue_thu', N, 'advance_at')`. **Re-keying `quiz_schedule` to
    `(instructor_id, meeting_days, quiz_number, quiz_date)` breaks this test's regex
    and intent.** This plan **rewrites that block** into the new guard: parse
    `data/quiz_schedule.csv` and assert its rows equal the rows the sync would UPSERT
    (data-file ↔ DB-seed) over the new key — replacing the old "SQL-seed ↔ TS
    SCHEDULE" comparison entirely.
  - The `resolveActiveQuizFromEntries`-style tests feed `quiz_date @ meeting_time`
    and must cover the Nov 1 2026 DST fall-back (see §8 step 3).
- **Per-instructor keying makes divergence first-class.** Because the key includes
  `instructor_id`, a per-instructor date divergence (a shifted date, a skipped quiz,
  a different holiday for one instructor) is **expressible by editing that
  instructor's track** — no schema change needed. A one-off single-section shift can
  still use the manual "set current quiz" override (§5).

### 2.4 In-class app joins the core: `icw_sessions.section_id`

```sql
-- 1. Close any pre-existing open row BEFORE the column add, so no orphan with a
--    NULL section_id survives the swap to section-scoped logic.
update icw_sessions set closed_at = now() where closed_at is null;

-- 2. Add the column. NOT NULL is enforced going forward; backfill existing rows
--    to a sentinel ('debug') so the constraint can be added without a default.
alter table icw_sessions add column if not exists section_id text;  -- references sections(id)
update icw_sessions set section_id = 'debug' where section_id is null;
alter table icw_sessions alter column section_id set not null;

-- 3. One live question PER SECTION. section_id is NOT NULL, so the partial-unique
--    index has no NULL hole (Postgres treats NULLs as distinct).
drop index if exists icw_one_live;
create unique index if not exists icw_one_live_per_section
  on icw_sessions (section_id) where closed_at is null;
```

**Why `NOT NULL`:** with a nullable `section_id`, the partial-unique index would
let *multiple* open rows with `NULL` section_id coexist (NULLs compare distinct),
silently breaking the one-live guarantee — including the blank/ad-hoc open path
in `api/admin/open/route.ts` (`blankQuestion`). So every open, including ad-hoc
ones, must carry a section: the admin "open" flow requires the instructor to pick
the section first (§3.3). (`nulls not distinct` is an alternative, but requiring a
real section is cleaner and matches the per-instructor model.) FK to `sections`
stays optional given the cross-app read convention; the column + index are the
functional change.

Students now resolve to a real `section_id` via their access code, retiring the
whole name-matching identity stack (full deletion list in §3.3 — it is more than
`cohorts.ts` + `roster.json`). **`icw_submissions.cohort` — decision: keep the
column, backfill it at submit time from the section's human-readable display string**
(rendered from `meeting_days` + `meeting_time` via the shared formatter, §2.2 — not
the bare `label`, which is now just a name). It stays human-readable in the CSV
export; `web/src/lib/csv.ts` is unchanged (it already emits `cohort`); only the
*source* of the value changes (resolved section, not free-text cohort).

### 2.5 Setup site: `cw_repos.org` + per-instructor provisioning

```sql
alter table cw_repos add column if not exists org text;  -- 'USC-DSO-576-PS' | 'USC-DSO-576-YA'
```
Org is resolved at provision time: `student → section → instructor → github_org`.
The `org` column records the result for auditing.

### 2.6 Resulting relationships

```
instructors ──< sections ──< students ──< access_codes (1:1)
     │             │              │
     │             │              ├──< attempts ──< attempt_items
     │             │              └──< cw_repos (org from instructor)
     │             │
     └─ (instructor_id, meeting_days) ──> quiz_schedule (per instructor+pattern; advance_at computed @ meeting_time)
sections ──< icw_sessions (section_id) ──< icw_submissions
```
A student's instructor is **derived** via `section → instructor` (no redundant
`instructor_id` on `students`).

---

## 3. Per-app changes

### 3.1 course_website (setup site)

- **Data-driven sections (the structural change).** Today `content/site.ts`
  exports a static `SECTIONS` array, a `SectionId` union, and a *synchronous*
  `isSection()` type guard. `AccountLink.tsx` is a **client component** that reads
  `SECTIONS`/`SectionId` at render and prefills synchronously from
  `localStorage`. Making sections data-driven is therefore not a drop-in:
  - **Consume the single core contract, don't re-implement it.** The section list
    comes from the quiz app's `GET /api/sections` (the one `loadRealSections()`
    home, §1/§3.4) — `RealSection[]` with `{ id, label, instructor_id,
    instructor_name, github_org, meeting_days, meeting_time }`. The setup site does
    **not** define a second service-role section reader; it may keep a thin
    same-origin `/api/sections` route that proxies the quiz endpoint for the client
    fetch, but the data + shape originate there. (Setup remains a direct *writer* of
    `students`/`cw_repos`, which it already owns; only the section read is
    centralized.)
  - `AccountLink` becomes **async**: `fetch('/api/sections')` on mount; render a
    loading state while it resolves and a clear error/empty state if it fails (the
    form must not silently show zero sections — the upstream endpoint being
    unreachable is one such failure). The Professor/Section selects are populated
    from the response; the `localStorage` prefill still hydrates the field values
    but the *option lists* come from the fetch. Option labels are rendered from
    `meeting_days` + `meeting_time` via the shared formatter (§2.2), not a time
    baked into `label`.
  - Remove `SECTIONS`/`SectionId`/`isSection` from `content/site.ts` (or reduce
    `SectionId` to `string`). Note this is the **same file that inlines
    `COURSE_APPS`/`CourseAppKey`** (`content/site.ts:43-49`) — the setup site has
    **no** `courseApps.ts` (see §3.4 copy-sync guard).
- **Form (`AccountLink.tsx`):** add a **Professor** `<select>`; selecting a
  professor filters the **Section** `<select>` to that instructor's sections
  (labeled with day/time). The chosen `section_id` is saved; instructor is
  derived. Validate section ∈ instructor on submit.
- **Server-side validation (`lib/validate.ts`):** `validateProfile` currently
  calls the sync `isSection()` over the static union (`validate.ts:34`). With
  sections in the DB this becomes an **async** check: validate `section` against
  the list from `GET /api/sections` (the core contract), and reject a section whose
  instructor doesn't match the submitted professor. `api/profile` must `await` the
  now-async validator.
- **Provisioning (`lib/github.ts`, `lib/provision.ts`):** thread an `org`
  parameter through `repoOwner()`, `studentRepoName()`, `createFromTemplate()`,
  `inviteToOrg()`, **and `expectedClone()`** (`provision.ts:88`, which also calls
  `repoOwner()` to build the clone URL shown to the student — it must resolve the
  per-instructor org too) instead of reading the single `GITHUB_REPO_OWNER`
  global. `provisionOnboardingRepo(student)` resolves org from the student's
  instructor (`student → section → instructor → github_org`); the `cw_repos.org`
  column records the result.
- **Stale fallback defaults:** `github.ts` hardcodes `'USC-DSO-576-Shi'`
  (`repoOwner`, L23) and `'USC-DSO-576-Shi/01-onboarding-template'` (`templateRepo`,
  L28). After the org rename these defaults are wrong if the env is unset — update
  them to `USC-DSO-576-PS` (or drop the fallbacks and require the env so a
  misconfig fails loudly rather than provisioning into a dead org).
- **Org ops are split manual / scripted (D9).** The org **rename**
  (`USC-DSO-576-Shi` → `USC-DSO-576-PS`) and new-org **creation** (`USC-DSO-576-YA`)
  are **not** API/`gh`-scriptable for free orgs — the executor **directs the user**
  through the GitHub web UI with exact click-steps (§8 step 2). Everything else this
  provisioning code relies on (create-repo-from-template, set private, invite
  collaborator, org membership invite) **is** `gh`/PAT-scriptable, given the provision
  PAT has admin on both orgs after creation.
- **Template repo:** keep a **single** template (createFromTemplate can generate
  into a different org than the template lives in, as long as the PAT has access).
  `GITHUB_TEMPLATE_REPO` stays one value; only the target org varies.
- **UI copy:** make org-name strings in `AccountLink.tsx` (the "join the
  USC-DSO-576-Shi organization" text + invitation URL, currently hardcoded
  ~L222–227) and `content/stages.ts` instructor-dependent (derive from the chosen
  instructor's `github_org`).
- **Access code shown ON SCREEN (the access-code distribution mechanism — no email,
  E1).** Auto-email is out of scope (§5b), so the setup page itself is the
  minimum-viable distribution channel. When a student's record is created/updated and
  provisioning succeeds (the synchronous `POST /api/provision` success path), **and**
  when a roster-matched student claims/relinks post-cutoff (§3.1b Phase 2), the
  `AccountLink` success UI (`components/AccountLink.tsx`, the `account-saved` block
  rendered when `saved`) PROMINENTLY shows the student's access code, e.g. *"Your
  access code is **XXXX** — you'll use it to log into the quiz and in-class apps;
  save it."*
  - **A code MUST be MINTED on the setup-site path — it is not enough to only display
    one.** Verified in code: access codes are minted **only** by the Python scripts
    (`practice_quiz_demo/scripts/seed_roster.py` `generate_code`/`ensure_code`,
    `seed_debug_codes.py`); the setup site never creates an `access_codes` row —
    `course_website/lib/students.ts` `upsertProfile` writes only the `students` row, and
    `course_website/app/api/profile/route.ts` `stateForEmail` returns `{ profile, repo }`
    with no code. So a **Phase-1 self-signup** student (who signs up via the setup site
    **before any roster exists**, §3.1b Phase 1) has **NO `access_codes` row**, and there
    would be nothing to display. The setup-site create/upsert path must therefore
    **ensure a code exists** (idempotent, one per student). **Chosen mechanism (mirrors
    the §3.4 "HTTP owns identity" decision so `resolveStudentByCode`'s owner stays the
    sole minter):** the quiz app exposes **`POST /api/ensure-code` `{ student_id | email }`
    → `{ code }`** that ports `ensure_code`/`generate_code` (idempotent: return the
    existing code or insert one), and the setup site calls it from `provisionOnboardingRepo`
    / the profile-upsert path. (Alternative, if a cross-app call is undesirable: port
    `ensure_code` into TS inside `upsertProfile`/provision — same idempotent behavior.
    Either way the access_codes write happens on the setup-site path, not only in the
    Python pipeline.) For roster students the code is minted by `import_roster.py`'s
    `ensure_code` (§4) instead; `ensure_code` being idempotent means both paths are safe.
  - **Then surface it everywhere a student's state is returned:** `stateForEmail()` in
    `app/api/profile/route.ts`, the `POST /api/provision` response, **and**
    `GET /api/profile` (returning-student prefill) all add `access_codes.code` to the
    JSON they already return. The code is also auto-cached on first login by the existing
    `pq_code`/`localStorage` path in the quiz app (`StudentApp.tsx`). No email, no
    100/day cap, no verified domain.

### 3.1b Enrollment lifecycle & access control (E2)

Enrollment has **two phases**. There is **no separate global phase variable** —
"closing enrollment" is simply flipping each section's `enrollment_open` flag
(§2.2/E3) off; the phase a given section is in *is* its flag value.

- **Phase 1 — open (self-signup, today's behavior).** Any `@usc.edu` student uses the
  setup site to create their `students` row, **self-select** a section, get an access
  code (shown on screen, §3.1) and link GitHub — but **only for sections whose
  `enrollment_open=true`**.
- **Phase 2 — roster-authoritative (after the instructor closes their sections).** The
  USC roster CSV (imported via the round-trip tooling, §4/E4) becomes ground truth.
  **New self-signups are BLOCKED.** A person may still come to the setup site to
  **(re)link/update their GitHub**, but **only if the USC email they enter EXACTLY
  matches** (normalized: lowercased + trimmed) an existing student/roster email; an
  **unknown** email is rejected with *"enrollment closed — contact your instructor."*
  Post-cutoff the section is **not** self-picked — it comes from the roster — and on
  success the page displays the student's access code (§3.1).

**Where the gate is wired (course_website):**
- **`lib/validate.ts` (`validateProfile`)** today is synchronous and only checks
  `isSection()`. It already lowercases/trims `email`. The section check becomes async
  (validate `section` against `GET /api/sections`, §3.1); add the enrollment gate:
  resolve whether the submitted `email` already exists as a student/roster row (via a
  helper in `lib/students.ts`, normalized compare).
- **Order of checks — the existing-student relink path SHORT-CIRCUITS BEFORE the
  section/instructor validation.** `validateProfile` resolves the email-existence check
  **first**. For an **email-matched EXISTING student**, the submitted `section`/`professor`
  is **ignored** (at most soft-validated, never used to reject): the student keeps their
  current/roster-assigned `section_id`, so the form's section selects are not load-bearing
  and a stale or mismatched professor+section in the POST must **not** fail validation —
  that path is the relink the plan always wants to allow (§3.1b Phase 2). The async
  `GET /api/sections` membership check **and** the "reject a section whose instructor
  doesn't match the submitted professor" rejection (§3.1) apply **ONLY to NEW
  self-signups** into an `enrollment_open=true` section. Without this ordering, a
  legitimate relink whose form carried a stale section/professor would be wrongly
  rejected.
- **`lib/students.ts` (`upsertProfile`)** is the create/upsert path. Split the decision:
  a **NEW** email may upsert **only** for a section whose `enrollment_open=true`; an
  **EXISTING** (email-matched) student may always (re)link/update GitHub regardless of
  the flag (and, in Phase 2, keeps its roster-assigned `section_id` rather than a
  self-picked one); an **unknown** email when all relevant sections are closed →
  rejected (`enrollment_closed`). Add `getStudentByEmail`-style existence + a
  per-section `enrollment_open` read.
- **`app/api/profile/route.ts`** must `await` the now-async validator and return the
  new `enrollment_closed` error (surfaced by `AccountLink`'s `messageFor`).
- **`app/api/sections`** (the same-origin proxy of the quiz app's `GET /api/sections`,
  §3.1/§3.4) carries each section's `enrollment_open` so `AccountLink` can hide/disable
  closed sections client-side. The server gate in `validate`/`upsertProfile` is the
  authoritative check; the client filter is UX only.

### 3.2 practice_quiz_demo (quiz app)

- **Sections data-driven — exact call sites.** Per the §1 type strategy, section
  ids become `string`, `REAL_SECTIONS` becomes a runtime `loadRealSections()`
  (DB, `is_real=true`), and `MeetingDays = "mon_wed" | "tue_thu"` keys the
  in-code schedule shape. The TS `SCHEDULE` const is **no longer the canonical
  source** — that role moves to the checked-in data files (§4, D4). `SCHEDULE`
  may be retained only as an empty-DB **fallback** that imports the JSON, or deleted
  if the fallback reads the JSON directly. Every site below changes; none may keep a
  compile-time `Record<RealSectionId, …>` that no longer enumerates sections:
  - `src/data/schedule.ts` — re-key any retained `Record<…>` on `MeetingDays`;
    `resolveActiveQuiz(section: RealSectionId)` → keyed by `MeetingDays`; remove
    `REAL_SECTIONS`. The dates here are sourced from `data/quiz_schedule.csv`, not
    hand-maintained (§4).
  - `src/lib/schedule-db.ts` — `ScheduleBySection`/`codeScheduleEntries`/
    `getScheduleRows` move from per-section `quiz_schedule` rows to the re-keyed
    `quiz_schedule` (`instructor_id, meeting_days`) + each section's `meeting_time`
    (compute `advance_at`). Make the fallback **safe**: if a section's
    `(instructor_id, meeting_days)` track has no rows *and* no JSON fallback entry,
    skip it with a clear log/throw — never index a missing track (today that would be
    `undefined` and crash).
  - `src/lib/admin.ts` — `advanceSectionsBySchedule` (L149–168) loops
    **`loadRealSections()` from the DB**, not the fixed `REAL_SECTIONS`; for each
    section it resolves the active quiz from its `(instructor_id, meeting_days)`
    track at its `meeting_time`. Return type's `section` field becomes `string`.
  - `src/components/AdminApp.tsx` (L221–278) — component state typed
    `Record<RealSectionId, …>` becomes `Record<string, …>` keyed on the
    fetched section ids.
  - `src/components/AdminApp.tsx` — **the hardcoded section-picker dropdowns must
    also become data-driven, or an admin can't target `ya_*` from the UI even though
    the routes now accept them.** Three spots still offer ONLY `mon_wed`/`tue_thu`:
    the **Roster add-student** form's `useState("mon_wed")` default (**L334**) and its
    `<option value="mon_wed">/<option value="tue_thu">` dropdown (**L414–415**), and the
    **Per-quiz progress** form's `<option>` dropdown (**L563–564**). Populate **both**
    dropdowns from the fetched `loadRealSections()` / `GET /api/sections` list (scoped to
    the admin's scope, per the scope helper), and default the section state to the
    **first in-scope section** instead of the literal `"mon_wed"`. (The Section-switcher
    table at L165–167 already maps over the fetched `/api/admin/sections`, so it needs no
    change — only these two hand-written `<option>` lists + the stale default do.)
  - `src/app/api/admin/roster/route.ts` (**L9**, not L25) — the hardcoded
    `VALID_SECTIONS = new Set(["mon_wed","tue_thu"])` and the `"section must be
    mon_wed or tue_thu"` error reject Yegane's roster. Validate the CSV's `section`
    against `loadRealSections()` instead, and word the error from the live section
    list.
  - `src/app/api/admin/students/route.ts` — **same `VALID_SECTIONS` bug at L10**
    (its `POST` returns `bad_request` for any `ya_*` section, so manual add-student
    for Yegane is broken). Validate `section` against `loadRealSections()` and
    reject a section the caller's scope can't write (see scope rule below). Also
    its `GET` calls the **unscoped** `listStudents()` (`admin.ts:42`) which returns
    the *whole* roster — give `listStudents()` a scope filter so `GET` returns the
    in-scope roster (everything for super-admin; caller's sections + shared
    otherwise); see the scoping list below.
  - `src/app/api/admin/{sections,schedule,download}/route.ts` and
    `schedule-db.ts` — any remaining `RealSectionId` annotations become `string`.
- **Per-instructor admin with super-admin (login route + cookie payload + guard
  reshape, D2).**
  - **Login route (`src/app/api/admin/login/route.ts`).** Today it reads
    `{ password }` and compares to `ADMIN_PASSWORD`. New contract: it reads
    `{ username, password }` and resolves a **scope**:
    - `username === 'ya'` → look up `ADMIN_PASSWORD_YA`, scope = `'ya'`.
    - `username === 'ps'` → look up the **optional** `ADMIN_PASSWORD_PS`, scope =
      `'ps'` (Peng may instead use the super login).
    - `username === 'admin'` **or empty** → compare against legacy `ADMIN_PASSWORD`,
      scope = **`'all'`** (super-admin).
    - Otherwise `invalid_password`. All comparisons use `safeEqual`. On success it
      calls `setAdminCookie(res, scope)`.
  - **Login form** lives in `src/components/AdminApp.tsx` (the admin login UI) —
    add a **username** field alongside the existing password field and POST both.
  - **Cookie + guard.** `setAdminCookie` (`auth.ts:48-49`) now takes the `scope` and
    signs `{ scope }` (`'all' | instructor_id`) instead of `{ admin: true }`. The
    guard `readAdmin(req)` (`auth.ts:20`) changes return type from `boolean` to
    `{ scope } | null`; **every** admin route that calls it reads `scope` and scopes
    its queries via the helper below.
  - **Scope helper.** `scope === 'all'` → **every section** (super-admin). Otherwise →
    `{ sections where instructor_id = scope } ∪ { instructor_id IS NULL }` (the shared
    bucket — `debug` carries NULL; keyed on ownership, not `is_real`, per §2.2).
    `GET/POST /api/admin/sections`, `roster`, `students`, `progress`, `schedule`,
    `codes`, `download`, and the new `enrollment` route (E3) all filter through it.
  - **Section-targeted writes.** `setSectionQuiz` and any section-targeted write are
    allowed iff `scope === 'all'` **OR** `target.instructor_id === scope` **OR**
    `target.instructor_id IS NULL`; else **403**.
- **Schedule write path DROPPED — `/api/admin/schedule` becomes read-only (D6).**
  Today `POST /api/admin/schedule` upserts `advance_at` rows. Schedule editing now
  happens **offline via the data file + sync script** (§4, D4), not in the app, so
  the write path can simply be **deleted**: `POST /api/admin/schedule` goes away, and
  `GET /api/admin/schedule` serves, **read-only**, each section's
  `(instructor_id, meeting_days)` `quiz_schedule` rows + the computed `advance_at`
  (= `quiz_date @ meeting_time`) for viewing the current schedule. This is not an
  immutability claim — the schedule **is** editable, just via file-sync rather than an
  in-app editor (Peng's stays stable; Yegane's is independently editable). Dropping
  the route shrinks the admin-ownership surface to *scope a read* (no write to
  authorize). The read-only schedule view is optionally surfaced in a "my sections"
  admin view (below / O8).
  - **The client editor that POSTs to the dropped route must be removed/neutered too,
    or the Save button 404/405s.** `AdminApp.tsx`'s `ScheduleEditor` still wires a
    write path: `editEntry` (**L236**) mutates the per-entry `advance_at`, `save`
    (**L248**) `POST`s `{ section_id, entries }` to `/api/admin/schedule`, and the
    per-entry `<input type="datetime-local">` + the "Save … schedule" button (L304–320)
    drive them. When the `POST` route is deleted, **delete `editEntry` and `save`,
    replace the `datetime-local` inputs with read-only text, and drop the Save button**,
    so the schedule block becomes a **read-only render** of `GET /api/admin/schedule`'s
    rows + computed `advance_at`. Leaving the editor wired to a deleted route is a
    broken UI path.
- **Per-section enrollment toggle (NEW, E3) — self-service, scoped, reversible.** Each
  instructor's admin lists **their** sections (per the scope helper), each with an
  **enrollment open/close toggle**, plus a one-click **"open/close ALL my sections"**
  button. New route **`POST /api/admin/enrollment` `{ target, open }`** where `target`
  is either a **single `section_id`** or the **bulk wildcard `'in_scope'`** (deliberately
  **NOT** the literal `'all'` — `'all'` is already the super-admin *scope* value on the
  cookie, and reusing it for the bulk-target wildcard invites the bug of requiring
  `scope === 'all'` to use the bulk button, which would break Yegane's "open/close ALL
  **my** sections").
  - **Single-`section_id` target:** allowed iff `scope === 'all'` **OR**
    `target.instructor_id === scope` **OR** `target.instructor_id IS NULL`, else **403**.
  - **Bulk `'in_scope'` target:** the route **resolves it through the scope helper** to
    the caller's in-scope section set — for a scoped instructor (`ya`) that is *her
    sections ∪ the shared `instructor_id IS NULL` bucket*; for the **super-admin
    (`scope === 'all'`) it is EVERY section across BOTH instructors** — and **flips each
    section in that set**, applying the same per-target check **element-wise**. So the
    super-admin's bulk action is the closest thing to a "global open/close" and **does
    span both instructors' sections by design** — this is explicit and acceptable, **not**
    a violation of the per-instructor independence invariant (a scoped instructor still
    can never touch the other's sections; only the `'all'` super-admin spans both).
  It flips `sections.enrollment_open`. Toggled from the instructor's **own** admin login
  (Yegane via `ADMIN_PASSWORD_YA` scope `'ya'`; Peng via super `'all'` or optional
  `'ps'`); the super-admin can toggle any section. Fully **reversible** (flip on/off any
  number of times) and **independent** between instructors (Yegane can stay open after
  Peng closes). This lives in the **quiz app's** admin (the app that owns the
  section/instructor scope model, `AdminApp.tsx`); the setup site only **reads** the
  flag via `GET /api/sections` (§3.1/§3.1b). This is the single switch that moves a
  section between Phase 1 and Phase 2 (§3.1b).
- **Quiz-change audit log written here (paper trail, E1).** Every quiz advance —
  whether from the cron or a manual "set quiz" — writes a row to the new
  **`quiz_change_log`** table (§5). `setSectionQuiz` (`admin.ts:123`) is the single
  choke point both paths flow through (`advanceSectionsBySchedule` calls it per due
  section, `admin.ts:163`), so thread a `trigger` arg (`'cron' | 'manual' | 'sync'`)
  and the `actor` (cron name or admin scope) into it and insert the
  `(section_id, from_quiz, to_quiz, trigger, actor)` row on each real change. This is
  the durable, exportable paper trail to catch an erroneous cron fire — **no email.**
- **Read-only "my sections" admin view (OPTIONAL / deferred, D10).** The user did not
  ask for a per-instructor section view, and the `quiz_change_log` + `cron_health`
  tables (§5) already give a durable, exportable observability trail. So this stays
  **optional**: if built, it is a natural read-only home for each section's
  `meeting_days`/`meeting_time`/`section_number`/current quiz, its `enrollment_open`
  state, the read-only schedule (above), and the cron's `last_success_at` health (§5).
  Not in the do-now scope. See O8.
- **Schedule data:** seed the re-keyed `quiz_schedule` (§2.3) from the data files via
  the sync script (§4); Yegane's `(ya, mon_wed)` track is seeded as a copy of Peng's
  and then editable. Cron fire times: see §5.

### 3.3 in_class_work_app

> **Bigger than v1 implied.** This app currently has **no per-student session**
> (its `auth.ts` is admin-only; students submit by name via `cohorts.ts` /
> `resolveIdentity`) and the **entire session layer is global** — `sessions.ts`
> never filters by section. Both gaps must be closed for the §9 "neither closes
> the other" test to pass.

- **Student auth via shared access code (new).** Add `SESSION_COOKIE`
  (`icw_session`), `readSession`, `setSessionCookie`, `SessionPayload {
  access_code_id }` mirroring the quiz app's `auth.ts`. Two entry paths:
  (a) **token hand-off** from the quiz app's nav (§3.4 — verify with shared
  `SESSION_SECRET`, mint `icw_session`, redirect to a clean URL);
  (b) **direct code entry** for students who land here first, cached in
  `localStorage` like `pq_code`.
- **Resolve student → section from the code — over HTTP, not a copied module.** The
  quiz app already does this in **`resolveStudentByCode(code)`
  (`practice_quiz_demo/web/src/lib/attempt.ts:76`)**, called by `POST /api/session`
  — it validates the code against `access_codes` and returns `{ access_code_id,
  student_id, … }` plus the student's section. **The quiz app exposes it as
  `POST /api/resolve-code`** (returning `{ access_code_id, student_id, section_id }`);
  the in-class app **calls that endpoint** rather than copying/porting the function.
  Likewise the admin section picker reads `GET /api/sections` (§1). This is the §3.4
  read-shared-core-over-HTTP decision: the in-class app **never reads non-`icw_`
  tables**, so the original "never touch another app's tables" isolation is
  *preserved*, not relaxed, for this app (see §7). `resolveStudentByCode` stays a
  single implementation in the owning quiz app — no fourth/fifth hand-synced copy.
- **Per-section session layer — scope EVERY helper, not just open/live/submit.**
  `sessions.ts` is global today; thread `section_id` through all of it:
  - `getOpenSessionRow()` (L44) and `getLiveSession()` (L58) → take `section_id`
    and add `.eq("section_id", …)`.
  - `openSession()` (L92) → take `section_id`, write it on insert, and close only
    **that section's** open row (the blind `.update(...).is("closed_at", null)` at
    L102–106 becomes `….eq("section_id", section_id)`); also require `section_id`
    for the blank/ad-hoc path (§2.4: it is NOT NULL).
  - `extendSession()` (L133) and `closeOpenSession()` (L149) → take `section_id`
    and operate on that section's live/open row only.
  - `listSessions()` (L182) and the admin `state`/`sessions`/`submissions` reads →
    filter by `section_id` so an instructor sees only their section's history.
- **Routes that flow through the above:** `/api/live`, `/api/submit`,
  `/api/admin/{open,close,extend,state,sessions,submissions}` all gain the
  section dimension. **`/api/admin/open/route.ts` has no section param today** and
  must gain one (the admin UI picks the section before opening, including for a
  blank box).
- **`/api/admin/export/route.ts` — add an ownership check (currently missing).** It
  takes `?session=<id>` and calls `getSession` + `listSubmissions` with **no**
  ownership check (L18–24), so once sections exist an instructor could export another
  instructor's submissions by passing its session id. After `getSession`, reject
  (403) unless `scope === 'all'` (super-admin) **or** `session.section_id`'s owning
  `instructor_id` equals the caller's scope **or** is NULL (shared).
- **Question bank ownership (`/api/admin/questions`) — decide and document.** The
  question bank is **shared across instructors** (questions are course content, not
  per-section), so `questions` reads/writes are *not* instructor-scoped; only
  *sessions* (which question is live in which section) are scoped. State this so the
  scoping boundary is explicit rather than left ambiguous.
- **Per-instructor admin with super-admin:** mirror the quiz app — login route
  `in_class_work_app/web/src/app/api/admin/login/route.ts` takes
  **username+password** resolving a **scope** (`'all'` for the legacy `ADMIN_PASSWORD`
  super-admin / username `admin`; `'ya'`; optional `'ps'`) per §3.2/D2; add the
  username field to the in-class admin login form in `src/components/AdminLive.tsx`;
  cookie `{ scope }`, `readAdmin` returns the scope. The super-admin sees/opens
  sessions for **all** sections; a scoped instructor sees only their own sections plus
  the shared bucket (`instructor_id IS NULL`, §2.2).
- **Retire the entire name-matching identity stack (full deletion list).** Switching
  to access-code identity removes an entire UI flow + two routes, not just two data
  files. Delete and de-import, leaving nothing referencing a removed module:
  - `lib/roster.ts` (`resolveIdentity`, `rosterNames`), `lib/nameKey.ts` +
    `lib/nameKey.test.ts`, `lib/cohorts.ts` (`COHORTS`, `cohortLabel`).
  - `components/IdentityField.tsx` (the name/email/cohort entry + roster
    autocomplete flow) and its `.cohort-choice` CSS in `app/globals.css`.
  - `data/roster.json` (already `[]`) and the `ROSTER_JSON` env var.
  - `GET /api/roster/route.ts` (name autocomplete) — delete.
  - `GET /api/my-submission/route.ts` — today resolves by typed name
    (`resolveIdentity`); re-point to the authenticated `access_code_id` (or delete
    if the live view no longer needs it).
  - **Importers to rework, not just delete:** `api/submit/route.ts`
    (`resolveIdentity` + `cohortLabel`), `api/admin/state/route.ts` and
    `api/admin/submissions/route.ts` (both import `rosterNames`; `submissions` also
    `nameKey`) — these must move to access-code identity + section scoping.
  - `icw_submissions.cohort` is **kept** and backfilled from the section label at
    submit time (§2.4); `lib/csv.ts` is unchanged (only the value's source moves).

### 3.4 Shared: cross-app SSO + nav

- **Reuse `cookies.ts`; do NOT add a `handoff.ts`.** A hand-off token is just an
  HMAC-signed `{ access_code_id }` with a short `exp` — which is exactly
  `sign(payload, 60)` / `verify(token)` from the already-shared `cookies.ts`, over
  the same `SESSION_SECRET` and the same `SessionPayload` shape. A separate
  `handoff.ts` would be a *fourth* copied module wrapping functions both apps
  already have. The minter calls `sign({ access_code_id, kind: "handoff" }, 60)`;
  the receiver calls `verify()` and checks `kind === "handoff"` (a small namespace
  tag so a hand-off token can't be replayed as a full session cookie, and vice
  versa). If a helper is wanted for readability, add `signHandoff`/`verifyHandoff`
  *inside* the existing `cookies.ts` rather than a new file.
- **Where the token is minted, and the exact click flow (one mechanism, chosen).**
  `CourseNav` renders inside **client** components (e.g. `StudentLive.tsx`,
  `AdminLive.tsx`), but HMAC minting needs the server-only `SESSION_SECRET`, so it
  cannot run in the client nav. **Chosen mechanism: lazy fetch on activation**
  (rejecting render-time prop injection, which would mint a token that may be
  near-expired by click time given the ≤60s window). Add **`GET /api/handoff`**
  which, for the logged-in session, returns a fresh ≈60s token. `CourseNav`
  intercepts a click on a cross-app link (`onClick`, `preventDefault`), calls
  `GET /api/handoff`, then navigates to `targetHref + "?sso=" + token`. The token is
  thus minted at click and consumed immediately, so freshness is guaranteed and the
  secret never reaches the client. If the fetch fails, fall back to navigating
  without `?sso=` (the student simply re-enters their code on the target app).
- **One query-param name everywhere: `?sso=<token>`** (the v1 `/sso?t=…` vs
  `?sso=` contradiction is resolved in favor of `sso`). Each app gains an `/sso`
  route (or middleware) that reads `sso`, verifies it, sets its own session
  cookie, then 302-redirects to the same path **with `sso` stripped** (mitigates
  referrer/log leakage; pairs with the ≤60s expiry). Bidirectional (quiz↔in-class).
- **`CourseNav` + the canonical app list — mind the third copy's name.** The
  cross-app link list is `courseApps.ts` in the **quiz** and **in-class** apps, but
  in the **setup site** it is inlined as `COURSE_APPS` in
  `course_website/content/site.ts:43-49` (there is **no** `courseApps.ts` there).
  Update all **three** copies so `CourseNav` appends `?sso=` to logged-in cross-app
  links (per the click flow above). Setup-site nav links need no token (the student
  isn't logged in there).
- **Copy-sync guard (do now) — and what a diff can and cannot cover.**
  `cookies.ts` and `courseApps.ts` are hand-synced copies, and the two existing
  `cookies.ts` copies have **already drifted** (header comment + dropped comment
  lines), proving the convention is unenforced. A *byte-identical* diff is the
  wrong tool here for two reasons verified in the tree: (1) the existing
  `cookies.ts` copies differ only by comment/header lines — a naive diff would flag
  that intentional-or-harmless drift; (2) `auth.ts` is **deliberately not
  identical** across apps (cookie names `icw_admin` vs `pq_admin`/`pq_session`,
  admin TTL 7d vs 24h), so it cannot be byte-compared at all. The guard must
  therefore **normalize (strip comments + whitespace) and compare only the
  truly-identical helper bodies** (`sign`/`verify`/`safeEqual` in `cookies.ts`, the
  app-list data, and any new byte-identical helper), and **explicitly exclude
  `auth.ts`** and other intentionally-divergent files.
  - **The app list is not named `courseApps.ts` everywhere.** It is `courseApps.ts`
    in the quiz + in-class apps but the inlined `COURSE_APPS` literal in
    `course_website/content/site.ts` (§3.1 / finding above). A guard that diffs
    files *named* `courseApps.ts` would silently compare only 2 of 3 copies. The
    guard must **extract the `COURSE_APPS` array literal from all three real
    locations regardless of filename** and compare the normalized literals.
- **Two boundaries, drawn deliberately (the read-shared core moves to HTTP NOW).**
  v3 kept *everything* on copy-sync "for lowest churn," but this migration grows the
  cross-app surface past the very threshold v3 named for switching: the in-class app
  now needs `resolveStudentByCode` **and** `loadRealSections` **and** reads of
  `access_codes`/`students`/`sections`. Hand-copying identity/auth/business logic as
  a fourth and fifth byte-identical file — and asking the normalized diff-guard to
  police *that* rather than two frozen leaf utils — is the wrong trade. So we split
  the surface along what each piece actually is:
  - **Frozen leaf utils → copy-sync (unchanged).** `cookies.ts`
    (`sign`/`verify`/`safeEqual`, plus the optional `signHandoff`/`verifyHandoff`)
    and the `COURSE_APPS` app list are tiny, stable, and have no DB/identity logic.
    These stay hand-synced, now actually enforced by the normalized guard + CI.
  - **Read-shared core → HTTP, owned by the quiz app (committed now, not deferred).**
    `loadRealSections()` (served at `GET /api/sections`) and `resolveStudentByCode`
    (served at `POST /api/resolve-code`) live **only** in the quiz app. The in-class
    app and setup site consume them over HTTP. This is strictly better than copy-sync
    here: it keeps one implementation of identity/section logic, and it lets the
    in-class app **never touch non-`icw_` tables** — *preserving* the original
    isolation invariant instead of relaxing it (so §7's relaxation narrows to "the
    setup site writes `students`," which was already true). The cross-app HTTP
    boundary already exists for the token hand-off, so this adds endpoints, not a new
    transport.
  - **Not chosen: a shared workspace package.** Vercel monorepos *do* support a
    Root-Directory app importing a root workspace package (Turborepo / root install),
    so the v2 "not in build context" objection was wrong — but a workspace package is
    more build-config churn than the HTTP split for the same benefit, and the HTTP
    boundary additionally buys table isolation. Revisit only if a future need is
    genuinely shared *code* (not data) that can't sit behind an HTTP call.
- **Minimal CI (do now — it makes every test and the guard load-bearing).** There
  is **no CI in the repo** (no `.github/workflows`, no YAML; only per-app
  `"test": "vitest run"` scripts). A sync-guard or invariant test that nobody runs
  enforces nothing — and the `cookies.ts` drift proves manual discipline already
  failed once. Add one GitHub Actions workflow with a **matrix over the three app
  dirs** running `npm ci` + `vitest run` + the normalized sync-guard diff. The
  schedule test is now **self-contained** — it checks `data/quiz_schedule.csv` ↔ the DB
  seed (§2.3), with **no** sibling-repo (`course_contents` / `build_syllabi.py`)
  dependency (removed, D7) — so nothing in CI needs a second checkout. Without this
  workflow, R4's mitigation and this guard are aspirational.

---

## 4. Source of truth for section/schedule data — checked-in data files + sync (D4)

**The repo owns this data — self-contained, not the DB-as-primary and not a sibling
repo.** Instructor / section / schedule data lives in **human-editable, checked-in
data files** in the quiz app; a **sync script** UPSERTs them into the DB; the web app
reads from the DB (existing pattern). Workflow = **edit file → run sync → DB
updated**. Nobody hand-edits the DB.

**Data files (the canonical source):**
- `practice_quiz_demo/data/instructors.json` — `{ id, name, email, github_org,
  sort_order }` per instructor.
- `practice_quiz_demo/data/sections.json` — `{ id, instructor_id, meeting_days,
  meeting_time, section_number, label, is_real }` per section. Easy for a non-coder
  to edit a meeting time.
- `practice_quiz_demo/data/quiz_schedule.csv` — **CSV is the chosen format** (one
  decided extension, not "csv-or-json"): a flat table of rows
  `(instructor_id, meeting_days, quiz_number, quiz_date)` with a header line, picked
  over JSON because §4 sells this file as non-coder-editable tabular rows and the
  shape is purely rectangular. Easy for a non-coder to edit "when does each quiz
  transition." The file holds **all 39 rows explicitly** — three full tracks
  `(ps, mon_wed)`, `(ps, tue_thu)`, `(ya, mon_wed)`, 13 rows each. (`instructors.json`
  and `sections.json` stay JSON — they are keyed objects, not a flat row table.)

**Migrate Peng's existing in-repo dates into the data file.** The current
`src/data/schedule.ts SCHEDULE` (the only existing date source) is **migrated** into
`data/quiz_schedule.csv` as the `(ps, …)` tracks. **Yegane's `(ya, mon_wed)` track is
materialized into the same file as a one-time authoring step** — its 13 rows are
literally written into `quiz_schedule.csv` (copying Peng's `(ps, mon_wed)` dates at
authoring time), then hand-edited there like any other row. The sync does **not**
synthesize ya's rows at runtime; all 39 rows live in the file so the consistency
guard (§2.3) compares file-against-DB on equal row counts. After migration `SCHEDULE`
is no longer canonical — at most an empty-DB fallback that imports the CSV (§3.2).

**Sync script — named, with a defined responsibility split (D4/D5).**
`practice_quiz_demo/scripts/` gains:
- **`scripts/seed_core.py`** — the single seeder: reads all three data files
  (`instructors.json`, `sections.json`, `quiz_schedule.csv`) and UPSERTs
  `instructors`, `sections`, and the re-keyed `quiz_schedule` in one FK-safe pass
  (idempotent upserts, §2.1/§2.2/§2.3), using `DATABASE_URL` via the existing
  `scripts/db.py` (uv) pipeline. This is the script §8 step 1 calls "run the sync
  script."

**SYMMETRIC round-trip export/import tooling (D5/E5).** Also add, in
`practice_quiz_demo/scripts/`, an offline round-trip pair the user can drive as
**export CSV → edit in a spreadsheet → import back**:
- **`scripts/export_core.py`** — DB → local files for all relevant core tables, for
  ad-hoc offline editing ~once or twice a week. **It writes to a SEPARATE,
  non-canonical location — `scripts/out/` (gitignored) — NOT `practice_quiz_demo/data/*`.**
  This matters: `data/instructors.json` / `data/sections.json` / `data/quiz_schedule.csv`
  are the **canonical, hand-authored source of truth** that `seed_core.py` reads and that
  the §2.3/§4 consistency guard validates the DB seed against. If `export_core.py`
  overwrote those files from DB state it would (a) invert the "file is source of truth,
  nobody hand-edits the DB" invariant, (b) clobber hand-authored ordering/comments, and
  (c) make the consistency guard **circular** (the file regenerated from the very DB it is
  meant to validate). So the round-trip operates on the `scripts/out/` copy: export DB →
  `scripts/out/` → edit there in a spreadsheet → `import_core.py` upserts that copy to the
  DB. The canonical `data/*` files remain the seed source and are edited by hand for
  authoring changes.
- **`scripts/import_core.py`** — local files → DB. (`import_core.py` is the general
  form; `seed_core.py` is the first-run/idempotent case of the same upsert — they
  share one library upsert function, but both names are referenced so the boundary is
  explicit.) **The shared upsert takes an explicit `write_enrollment_open: bool`
  parameter** so the one function can serve both callers without contradiction:
  `seed_core.py` passes **`write_enrollment_open=False`** (so a re-sync of
  `sections.json` NEVER reopens a section an instructor closed — protecting the
  Phase-1/Phase-2 gate, §2.2), while `import_core.py` passes
  **`write_enrollment_open=True`** (so an offline bulk edit of `enrollment_open` in the
  round-trip actually applies). Without this parameter a single shared function could
  not both exclude `enrollment_open` from the do-update-set for seed and include it for
  import; the flag makes the divergence intentional and unit-testable.
- **They must be SYMMETRIC.** Every table `export_core.py` writes, `import_core.py`
  reads back **in the same shape**, so a literal round-trip works: export, change a few
  rows in a spreadsheet, re-import, and **only those rows change**. Import is
  **UPSERT-by-key** (idempotent). Symmetric coverage = the three core data files only:
  **sections** (incl. `enrollment_open`, `meeting_time`, `section_number`),
  **`quiz_schedule`**, and **instructors**.
- **Students/roster are NOT in the symmetric `export_core`/`import_core` pair** — they
  round-trip through a **non-symmetric** pair instead, and the plan says so explicitly to
  avoid claiming a students file that does not exist. The IN side is `import_roster.py`,
  which reads an **external, user-supplied USC roster export** (a different shape — USC
  email/name/section_number); the OUT side is `export_students.py` (E5), which writes a
  **denormalized, gitignored report** (name, email, section, instructor, access code,
  github_username, provisioning status, # short) shaped for a human/reminder list, **not**
  for upsert-by-key re-import. There is deliberately **no** single canonical students CSV
  you export, edit a row, and re-import symmetrically; the students loop is "external
  roster in (`import_roster.py`) → denormalized report out (`export_students.py`)."
- **DEFAULT = NO silent deletes.** A row removed from a CSV **stays in the DB** unless
  an explicit **`--prune`** flag is passed — so an accidental spreadsheet deletion can
  never wipe DB rows. (`enrollment_open` is round-tripped but, per §2.2, `seed_core`
  alone never reopens a closed section.)

**Roster import + reconciliation (E4) — one input shape of the round-trip tooling.**
- **`scripts/import_roster.py`** (or a documented mode of `import_core.py`) takes a
  **USC roster export** (USC email, name, section identifier mapped to our section via
  the `section_number` column). It:
  - **UPSERTs students matched by NORMALIZED email** (lowercased + trimmed);
  - **sets `section_id` AUTHORITATIVELY from the roster** — the roster **overrides** a
    self-selected section, automatically correcting students who picked the wrong one;
  - **generates an access code** for any new student (reuse `seed_roster.py`'s
    `ensure_code`/`generate_code`, one code per student, idempotent);
  - **FLAGS students present in the DB but ABSENT from the roster — but SCOPED to the
    imported sections only, never globally.** USC roster exports are per-section /
    per-instructor, so a single import (e.g. Yegane's CSV) covers only *some* sections.
    `import_roster.py` therefore first computes **the set of `section_id`s present in the
    input file** (mapping each row's `section_number` to our `sections.id`), and flags
    `on_roster=false` **only** for DB students whose `section_id` is in that imported set
    **and** whose normalized email is absent from the file. A student in a section the
    file does **not** cover (e.g. all of Peng's students when Yegane imports only her
    roster) is **left untouched** — never flagged. Without this scope, importing one
    instructor's roster would mark every other instructor's cohort `on_roster=false`,
    corrupting their status; this is a data-correctness constraint, not cosmetic. The flag
    uses the new **`students.on_roster boolean`** (or a `roster_status text`) set `false`
    for flagged rows. It does **NOT auto-delete** — the roster lags real enrollment, so a
    missing row is flagged for human review, never dropped.
  - Idempotent upsert-by-email; **no silent deletes** (same `--prune`-gated discipline).
  This is the Phase-2 ground-truth import that §3.1b's roster-authoritative gate reads.

**First-class STUDENT + ACCESS-CODES export (E5) — doubles as the reminder list.**
- **`scripts/export_students.py`** (or an `export_core` mode) writes, per student:
  **name, USC email, section, instructor, access code, github_username, provisioning
  status (`cw_repos.status`), and quiz progress / # questions short** of the active
  module's `required_count`. An **under-count-only** mode of this same export is the
  manual-reminder list (§5b(b)). It writes a **LOCAL-ONLY, gitignored** file (codes are
  **never committed**). Note: `scripts/.gitignore` currently ignores `codes-week*.csv`
  only — **broaden it** to also cover this export's filename (e.g. add `codes*.csv` and
  `students*.csv`) so the student/code dump can't be committed by accident.

**Consistency guard (no immutability, D6).** A test asserts the rows the sync would
write match the rows in the data file `data/quiz_schedule.csv` (data-file ↔ DB-seed,
§2.3). Concretely this is a **rewrite of the existing live test**
`schedule.test.ts:136 "migration seed matches the code SCHEDULE"` — which today
regex-reads the v1 `(section_id, quiz_number, advance_at)` seed and **breaks on the
re-key** — into a `data/quiz_schedule.csv` ↔ seed check over the new key (§2.3). The
`build_syllabi.py` cross-check is **removed** (D7), but note it is **already a
`describe.skipIf` no-op** (sibling repo not checked out), so it is dead code, not the
live coupling; there is **no** generated-SQL drift step — the data file is THE source.
The schedule **is editable** (via file-sync); the admin schedule UI is read-only for
**viewing** only (§3.2), not because dates are immutable.

**Schema ownership & apply order (the core is a prerequisite, not just additive).**
The shared core (instructors, sections columns, `quiz_schedule`, **and the
`cron_health` table §5**) is **owned by the quiz app** (it owns
`api/cron/advance-sections`); its migration creates the tables and the sync script
populates the data ones (`cron_health` is written at cron runtime, not seeded). The
in-class (`icw_sessions.section_id`) and setup (`cw_repos.org`) alters stay in each
app's own `db/schema.sql`, but they now *depend* on the core existing — the in-class
app reads `sections`/`students`/`access_codes`, so its `schema.sql` is no longer
self-sufficient. State the ordering explicitly in SHARED.md (§7): **the shared-core
migration + sync must run before the in-class/setup additive alters.** Each file stays
idempotent on re-run, but a fresh in-class/setup deploy against an un-migrated DB is
expected to fail until the core is applied (document this rather than letting it
surprise someone).

---

## 5. Quiz transitions: manual + cron (free tier is enough, D8)

- **Manual** per-section advance already exists (admin "set quiz") and is the
  floor — always available, now scope-checked (§3.2). It is the **precise override**
  when an instructor wants an exact flip time.
- **Cron**: `advanceSectionsBySchedule` is forward-only + idempotent and keys on
  Pacific wall-clock `advance_at` (= `quiz_date @ meeting_time`). Each section flips
  when its wall-clock `advance_at` passes; the cron is a DST-safe "tick" that advances
  any due section.
- **Vercel Hobby is enough — correcting the v4 "need Pro" premise.** Hobby now allows
  **100 cron jobs per project**, each **once-per-day** with **per-hour (±59 min)**
  precision. Sub-daily expressions and multi-hour single expressions **fail deploy**
  on Hobby — so each fire must be a **separate once-daily entry**. We cover **all**
  sections on the free tier with separate once-daily entries. **No Pro needed**;
  Pro's only benefit is minute precision, which we don't require (resolves O1).
- **NO day-of-week restriction — fire every day across the candidate UTC hours.**
  Earlier drafts restricted each entry to the quiz day-of-week (`* * 1` for
  `mon_wed`, `* * 2` for `tue_thu`), on the assumption that "transitions are always
  the first class of the week (Mondays / Tuesdays)." **The schedule data contradicts
  that assumption:** `mon_wed` Quiz 2 transitions on **Wednesday 2026-09-09** (Mon 9/7
  is Labor Day — see `schedule.ts:26` `'2026-09-09T12:30'` and the seed). A Monday-only
  cron never fires on Wed 9/9; the next fire is Mon 9/14, by which point
  `advanceSectionsBySchedule` computes `target` = the highest quiz whose
  `advance_at ≤ now` = **Quiz 3** (both 9/09 and 9/14 have passed). Students would sit
  on Quiz 1 from 9/09–9/14 and then **jump straight to Quiz 3**, and Quiz 2's live
  window would never occur via cron — breaking the §9 acceptance test "cron advances
  each section at/after its class time on its quiz day." Day-gating bakes in a
  "transitions are always Mondays" rule the data violates.
- **Why dropping the restriction is safe (and needs no gating).**
  `advanceSectionsBySchedule` is **forward-only + idempotent** and **loops ALL
  sections every fire**, advancing each to the highest quiz whose Pacific wall-clock
  `advance_at` has passed. So firing on a non-quiz day is a pure no-op, and firing
  daily across the candidate hours is harmless. We therefore use **plain once-daily
  entries with `* * *` (every day)**, one per candidate UTC hour — no weekday field.
  **This is a deliberate deviation from the intuitive "fire only Mondays/Tuesdays"
  design, and it is on purpose:** because the forward-only + idempotent logic makes a
  no-quiz-day fire a no-op, every-day fires are both harmless and **holiday-robust** —
  they survive a calendar shift like the Labor-Day Wed move of Quiz 2 (`mon_wed`
  Quiz 2 = Wed 2026-09-09, real data) that a weekday-gated cron would silently skip.
- **DST-robust fire times.** The advance *logic* compares Pacific wall-clock
  (DST-safe). The cron *fire times* are fixed UTC, so we fire across the candidate
  UTC hours that bracket each class start under both PDT and PST, and rely on the
  idempotent forward-only logic to make the extra fires harmless. ±59 min jitter means
  a flip lands within ~1h of class start; the manual override is the precise floor.
- **Concrete `vercel.json` entries (separate once-daily, every day, union of all
  class-start hours; tune exact hours):** the union of the Mon/Wed class hours
  (Yegane 11:00 + Peng/Yegane 12:30 + Yegane 14:00 PT = 18:00..22:00 UTC) and the
  Tue/Thu class hour (Peng 9:30 PT = 16:30..17:30 UTC, so 16:00..18:00 UTC):
  `0 16 * * *`, `0 17 * * *`, `0 18 * * *`, `0 19 * * *`, `0 20 * * *`,
  `0 21 * * *`, `0 22 * * *` (7 once-daily entries, all allowed on Hobby — well under
  the 100 cap). Each fires every weekday; the forward-only logic ignores the days a
  given section isn't due.
- **Test the cron covers every transition weekday (do now).** Add a unit test that
  the set of weekdays present in `quiz_schedule.quiz_date` (computed from the dates,
  e.g. Mon AND Wed for the Labor-Day week) is a subset of the weekdays the cron
  entries can fire on — trivially satisfied by `* * *`, but the test **fails loudly**
  if someone ever re-adds a day-of-week restriction that a holiday-shifted date would
  slip through. This is the guard that would have caught the Wed 9/9 skip.
- **Fallback priority if fewer entries are ever wanted** (not needed — Hobby supports
  all): the 12:30 hour (Peng + Yegane share it) and the 9:30 hour first, then 11:00,
  then 14:00 — but never drop a candidate hour without re-running the weekday/coverage
  test above.
- **Observability (do now — the cron becomes load-bearing).** Cheap adds while the
  route is being touched: structured-log each advance (`section`, `from`→`to`) and a
  distinct line when `changed.length > 0`; record `last_success_at` in a **one-row
  `cron_health` table** (typed/queryable; one row per cron name) at the end of each
  successful run. **The table needs DDL — it lives in the quiz app's schema** (owner
  of `api/cron/advance-sections`) and is created by the shared-core migration (§8
  step 1), not seeded by the sync:

  ```sql
  create table if not exists cron_health (
    name            text primary key,        -- e.g. 'advance-sections'
    last_success_at timestamptz,
    last_status     text,                    -- 'ok' | 'error' (optional)
    detail          text                     -- e.g. last changed-count / error msg (optional)
  );
  alter table cron_health enable row level security;  -- deny-all; service role bypasses
  ```

  The cron route UPSERTs its row (`insert ... on conflict (name) do update set
  last_success_at = now(), ...`) at the end of a successful run. The route
  (`api/cron/advance-sections/route.ts`) already returns `{ ok, changed }` — update
  `cron_health` and log around that call.

- **Quiz-change AUDIT LOG (durable paper trail, NOT email — E1).** Beyond
  `cron_health`'s "did the cron run" heartbeat, every individual quiz advance is
  recorded in a **`quiz_change_log`** table so an **erroneous cron fire is catchable
  after the fact** and the history is **exportable**. It is written on **EVERY**
  advance — cron *and* manual — at the single `setSectionQuiz` choke point (§3.2):

  ```sql
  create table if not exists quiz_change_log (
    id          bigint generated always as identity primary key,
    section_id  text not null,               -- which section flipped
    from_quiz   int,                         -- previous quiz number (null if first)
    to_quiz     int  not null,               -- new quiz number
    trigger     text not null,               -- 'cron' | 'manual' | 'sync'
    actor       text,                        -- cron name or admin scope ('all'|'ya'|'ps')
    created_at  timestamptz not null default now()
  );
  alter table quiz_change_log enable row level security;  -- deny-all; service role bypasses
  ```

  Like `cron_health`, this table is **owned by the quiz app** and created by the
  shared-core migration (§8 step 1), not seeded by the sync. It is the paper trail the
  user wanted (catch a bad cron fire) and doubles as an exportable change history.
  **No audit email.**

---

## 5b. Distribution & reminders WITHOUT email (E1 — Resend reversed)

**Decision (round-4): auto-email is OUT of the core / go-live scope.** Sending mail
from Vercel cannot reach `@usc.edu` reliably (it needs an owned, SPF/DKIM-verified
sending domain), and a free-tier provider's ~100-emails/day cap breaks the moment
~300+ students enroll over a few days. So the v5/v6 Resend design (a code-email in
`provisionOnboardingRepo`, a per-instructor audit email, and an
`api/cron/quiz-reminders` route) is **removed**, not deferred-but-plumbed. The user
will email any stragglers **manually** from their USC Marshall account. Each thing
email was going to do is replaced by a **reliable, no-dependency** mechanism:

- **(a) Access codes → SHOWN ON SCREEN (no email).** The setup page itself is the
  distribution channel: on a successful synchronous provision, and when a
  roster-matched student claims/relinks post-cutoff, `AccountLink` prominently displays
  the student's access code (full wiring in §3.1). **The setup-site path must MINT the
  code (idempotent `ensure_code`, via `POST /api/ensure-code` or a TS port — §3.1), not
  just display one** — a Phase-1 self-signup student has no code yet because today only
  the Python pipeline mints codes, so display alone would show nothing. The code is also
  auto-cached on first login (`pq_code`/`localStorage`). No 100/day cap, no domain. This
  is the minimum-viable distribution; the manual USC-Marshall email is the backstop for
  anyone who doesn't see it.
- **(b) Reminders → a DB EXPORT (no reminder cron).** Instead of emailing under-count
  students automatically, produce a **first-class export of under-count students** that
  the instructor emails manually via their own USC Marshall workflow. The export lists,
  per under-count student: **name, USC email, section, instructor, access code, and #
  questions short** of the active module's `required_count` (the homework target,
  `modules.required_count`). It is a mode/output of the student export tooling in §4
  (`scripts/export_students.py`). No reminder cron, no email provider.
- **(c) Cron-change audit → a DB AUDIT LOG (no audit email).** The paper trail to catch
  an erroneous cron fire is the durable, exportable **`quiz_change_log`** table (DDL +
  write path in §5), written on **every** advance (cron, manual, or sync), alongside
  the `cron_health` heartbeat. No audit email.

**Automated email = explicitly OPTIONAL FUTURE work, not plumbed now, not a go-live
dependency.** If the course ever obtains a verified USC/owned sending domain and a
provider whose volume fits the enrollment burst, the three mechanisms above could each
gain an email front-end (code email on provision, reminder send over the export list,
audit send on `quiz_change_log` insert). Nothing in this plan builds it, and the
go-live path does not wait on it.

---

## 6. Credentials / env changes

Per Vercel project, add/update:
- **All apps:** `SESSION_SECRET` must remain identical (already is) — required for
  token hand-off.
- **Setup site:** `GITHUB_REPO_OWNER` default → `USC-DSO-576-PS`; PAT
  (`GITHUB_PROVISION_TOKEN`, or Peng as owner) must have admin access to **both**
  orgs (after the new org is created in the web UI, D9). Org per student now
  comes from the DB, not this env.
- **Quiz + in-class (admin auth, D2):** `ADMIN_PASSWORD` is the **super-admin**
  (scope `'all'`, username `admin`/empty) — what Peng uses; `ADMIN_PASSWORD_YA`
  (username `ya`, scope `'ya'`); `ADMIN_PASSWORD_PS` (username `ps`, scope `'ps'`)
  **optional**. The username selects the scope (§2.1/§3.2). (End-state per O7: a
  `password_hash` on the `instructors` row removes the per-instructor env vars; the
  super-admin `ADMIN_PASSWORD` can remain as break-glass.)
- **No email env (Resend removed, §5b/E1):** there is **no** `RESEND_API_KEY` /
  `MAIL_FROM` / `CRON_AUDIT_TO`. Auto-email is out of scope; access codes show on
  screen, reminders are a DB export, the cron paper trail is the `quiz_change_log`
  table. (A future email front-end, §5b, would reintroduce these — not now.)
- DB migrations + the sync/export/roster scripts need `DATABASE_URL` (Supabase
  session-pooler) — already in Peng's `scripts/.env` / Vercel.

No `.in` file exists; the credentials live in gitignored `.env` files and Vercel
project settings (resolves O5 — `.in` meant `.env`).

---

## 7. SHARED.md / contract changes

- Document the new **shared core** (`instructors`, `sections`, `students`,
  `access_codes`). The quiz app **owns** it (reads + writes its own tables). Cross-app
  access is **over HTTP, not direct table reads** (§3.4): the quiz app serves
  `GET /api/sections` + `POST /api/resolve-code`; the in-class app consumes those and
  **continues to touch only `icw_` tables** (so the original "never touch another
  app's tables" rule is *kept* for in-class, not relaxed). The **one** documented
  exception is the **setup site writing `students`** (and its own `cw_repos`), which
  was already the case. So the rule becomes: "never touch another app's tables,
  except the setup site writes `students`; all other cross-app data flows over HTTP."
- **Data files own section/schedule data (new).** Document that `instructors`,
  `sections`, and `quiz_schedule` are sourced from the checked-in data files in
  `practice_quiz_demo/data/` and synced to the DB by `practice_quiz_demo/scripts/`
  (§4, D4/D5) — nobody hand-edits the DB; edit file → run sync. Yegane's schedule is
  decoupled from Peng's (her own `(ya, mon_wed)` track, §2.3).
- **Apply-order dependency (new invariant).** The shared-core migration + sync
  (quiz-app, §4) must run **before** the in-class/setup additive alters, which now
  depend on the core. Note that an in-class/setup deploy against an un-migrated DB
  fails by design until the core is applied — this is the one place the
  "each app's schema is independently additive" property is relaxed.
- **Correct the app-list note (it is wrong today).** `SHARED.md:48` claims "the
  Setup site keeps it under `lib/`" — it does **not**: the setup site has no
  `courseApps.ts`; its `COURSE_APPS` is inlined in `content/site.ts:43-49`. Fix that
  sentence, add the `?sso=` token-append note, and record the **copy-sync guard**
  (§3.4) — covering `cookies.ts` + the `COURSE_APPS` literal (extracted by content,
  not filename) and explicitly excluding `auth.ts` — as the enforcement for the
  hand-synced copies.

---

## 8. Execution runbook (order matters)

1. **DB + data sync:** apply the shared-core migration `2026XX_multi_instructor.sql`
   **first**, with statements in this **FK-safe intra-migration order** (the
   `sections.instructor_id` FK requires `instructors` rows to exist before any section
   references them): (i) `create table instructors`; (ii) seed `ps`/`ya` (idempotent
   upsert, §2.1); (iii) `alter table sections add column instructor_id … references
   instructors(id)` + the other section columns; (iv) backfill `mon_wed`/`tue_thu` to
   `ps`; (v) insert Yegane's `ya_*` sections (reference `ya`, now present);
   (vi) re-shape `quiz_schedule`: drop the v1 per-section
   `(section_id, quiz_number, advance_at)` columns / any `quiz_calendar` table, and
   `create table quiz_schedule` re-keyed `(instructor_id, meeting_days, quiz_number,
   quiz_date)` (§2.3) — and **edit `db/schema.sql:215-220` to this new shape** so the
   live schema file never shows the old one (§2.3); (vii) `create table cron_health`
   (§5 DDL); (viii) `create table quiz_change_log` (§5 DDL — the cron paper trail
   replacing the removed audit email); (ix) `alter table sections add column
   enrollment_open boolean not null default true` (§2.2/E3) and `alter table students
   add column on_roster boolean not null default true` (§4/E4 — roster-absent flag).
   **Also neutralize the committed `db/migrations/202606_quiz_schedule.sql`**
   so a full migration replay stays valid after the re-key — guard its legacy INSERT
   to a no-op (or convert it to the new shape), and note in its header it must not be
   replayed as-is post-rekey (§2.3). Then run **`scripts/seed_core.py`** (§4, D4) to
   UPSERT `instructors`/`sections`/`quiz_schedule` from `data/*` — the data file
   already contains all 39 `quiz_schedule` rows incl. Yegane's `(ya, mon_wed)` track
   (materialized at authoring time, §4), so the seed is a literal file→DB load, not a
   runtime copy. Then apply the in-class / setup additive alters (the in-class alter
   closes any pre-existing open `icw_sessions` row and adds the NOT NULL `section_id`
   before swapping to the per-section unique index, §2.4). *(needs DATABASE_URL)*
2. **GitHub orgs (D9 — split between manual web-UI and `gh`/PAT):**
   - **Manual, Peng in the GitHub web UI (executor DIRECTS the user with exact
     click-steps):** (a) **rename** `USC-DSO-576-Shi` → `USC-DSO-576-PS`
     (Org → Settings → "Rename organization"); (b) **create** `USC-DSO-576-YA`
     (the `+` menu → "New organization", Free plan). These two are **not** possible
     via API/`gh` for free orgs. *(Verified safe: only the public template + a few
     test repos exist in the org today — no real student repos to relocate.)*
   - **Scriptable via `gh`/the provision PAT (executor does these):** create repos
     from the template, set private, invite collaborators, org membership invites.
     After org creation, `GITHUB_PROVISION_TOKEN` (or Peng as owner) must have admin on
     **both** orgs. Ensure the template repo is marked a template.
3. **Code:** implement per-app changes (§3) on a branch per app
   (`feat/<app>/multi-instructor`). Add unit tests **as the modules are written**
   (cheap given the existing vitest setup, and they guard the exact §9 invariants):
   (a) hand-off token round-trip + ≤60s expiry + tamper/replay rejection
   (over `cookies.ts` `sign`/`verify`); (b) `openSession` per-section close — opening
   in section A leaves section B's live row untouched; (c) admin scope — a guard
   scoped to `ya` rejects a `ps` section while super-admin (`'all'`) passes, plus
   `setSectionQuiz` scope (§3.2/D2); (d) the schedule consistency guard (§2.3/§4 —
   data-file ↔ DB-seed; **no** sibling-repo cross-check);
   (e) **runtime `advance_at` composition + resolution** (the riskiest NET-NEW logic,
   replacing previously-stored full timestamps): given re-keyed `quiz_schedule` rows
   for an `(instructor_id, meeting_days)` track and a section `meeting_time`,
   `advanceSectionsBySchedule` / `resolveActiveQuiz` returns the correct quiz across
   the **Nov 1 2026 DST fall-back** (assert quiz 9 vs 10 at the `mon_wed` Nov 1/Nov 2
   transition, exercising the DST-safe lexicographic compare on the string-composed
   `'YYYY-MM-DD'+'T'+'HH:MM'`), **and** that a section whose `(instructor_id,
   meeting_days)` track has neither rows nor a fallback entry is **skipped** (not
   indexed as `undefined`, §3.2 fallback);
   (f) **enrollment gate** (§3.1b/E2): a NEW email is rejected (`enrollment_closed`)
   for a section with `enrollment_open=false` but accepted when `true`; an EXISTING
   (email-matched) student may relink GitHub regardless of the flag; and the
   `enrollment` toggle route enforces scope (a `ya`-scoped call cannot close a `ps`
   section); (g) **roster reconciliation** (§4/E4): import sets `section_id`
   authoritatively (overriding a self-pick), mints a code for a new student, and flags
   a DB-present/roster-absent student `on_roster=false` without deleting it, **and
   flagging is scoped to imported sections only** — a student in a section the imported
   file does not cover (another instructor's cohort) is left `on_roster=true`/untouched.
   Keep the suite green, and **wire the minimal CI workflow (§3.4)** in this same
   step — a GH Actions matrix over the three app dirs running `npm ci` +
   `vitest run` + the normalized copy-sync diff — so these tests and the guard run
   on every push, not just locally (the repo has no CI today).
4. **Vercel env:** set the new/updated vars (§6) in all three projects — only the admin
   super-admin/per-instructor passwords. **No email env** (Resend removed, §5b/E1).
5. **Deploy** all three (Vercel auto-deploys from the connected repo).
6. **Cron:** apply the §5 decision — the separate once-daily **every-day** (`* * *`,
   no day-of-week restriction) Hobby entries across the candidate UTC hours
   (`0 16..22 * * *`) for `advance-sections` (no Pro). **No reminder cron** — reminders
   are the manual DB export (§5b(b)/§4), not an automated send.
7. **Roster + enrollment cutover (Phase 1 → Phase 2, when the instructor is ready):**
   close enrollment by flipping the sections' `enrollment_open` flag off (admin toggle,
   §3.2/E3), then run `scripts/import_roster.py` against the USC roster export to make
   the roster authoritative (§4/E4). The import **scopes its `on_roster=false` flagging
   to the section_ids present in the imported file** (derived from each row's
   `section_number`), so importing one instructor's roster never touches the other
   instructor's students (§4). Repeatable as the roster updates.
8. **Smoke test** end-to-end (§9).
9. **Docs:** SHARED.md, each app's CLAUDE.md, `development/*/PROGRESS.md`.

I can do 1, 3, 4, 5, 6, 7, 9 autonomously (I have GH + Vercel + DB access). Step 2's
org **rename** + new-org **creation** are manual GitHub-UI actions the user must do —
I'll provide exact click-steps; everything else in step 2 I script via `gh`/the PAT.
No email setup is required (auto-email is out of scope, §5b/E1).

## 9. Acceptance / smoke tests

- Setup: a student picks Yegane → sees only her 3 sections → submits → gets a
  private repo under `USC-DSO-576-YA`; a Peng student lands in `USC-DSO-576-PS`.
- Access code on screen (§3.1/E1): a brand-new Phase-1 self-signup student (no roster
  yet) provisions on the setup page and is shown an access code — i.e. the setup-site
  path **minted** the code (idempotent `ensure_code`), not merely displayed a
  pre-existing one — with no email; it then logs them into the quiz app.
- Login: enter code in quiz app → click in-class nav → auto-logged-in (token
  hand-off), no re-typing; and the reverse.
- Enrollment lifecycle (§3.1b/E2): with a section's `enrollment_open=false`, a brand-new
  email is rejected ("enrollment closed"); an existing roster student with that exact
  email can still re-link GitHub and sees their access code. The `enrollment` toggle is
  reversible and scoped (Yegane can't close Peng's section).
- Roster authority (§4/E4): after `import_roster.py`, a student who self-picked the
  wrong section is moved to their roster section; a DB student absent from the roster is
  flagged `on_roster=false`, not deleted.
- In-class: Peng opens a question for `mon_wed`; Yegane opens a *different*
  question for `ya_b` (her 12:30 section) at the **same time** — neither closes the other;
  each section's students see only their own.
- Quiz: a scoped instructor's admin shows only their sections; the super-admin
  (`ADMIN_PASSWORD`) shows both instructors' sections; per-section quiz set works;
  cron advances each section at/after its class time on its quiz day.
- Cron paper trail (§5/E1): every advance (cron + manual) writes a `quiz_change_log`
  row (`section_id, from→to, trigger, actor`) and the run updates `cron_health` — both
  exportable, no email.
- Reminders (§5b(b)/E1): the under-count export lists each short student with their
  access code and # questions short, for the instructor to email manually.

## 10. Open items to confirm with user (at approval gate)

- **O1. RESOLVED** — cron runs on the Vercel **Hobby/free tier**; **no Pro** needed
  (separate once-daily every-day entries across the candidate UTC hours, **no
  day-of-week restriction** so a holiday-shifted transition can't be skipped, §5/D8).
  No billing decision.
- **O2.** Yegane's data (section numbers, email, office hours) — now **filled** in the
  data files (email `yalimoha@usc.edu`; section numbers ya_a=16315, ya_b=16316,
  ya_c=16317). Corrections are a data-file edit + re-sync (§4), not a migration.
- **O3.** Yegane's admin password value (`ADMIN_PASSWORD_YA` env).
- **O4.** Confirm single shared template repo is fine (recommended) vs
  per-instructor templates.
- **O5. RESOLVED** — "the `.in` file" meant the `.env` files; none separate exists
  (§6).
- **O6. REMOVED** — syllabus generation is out of scope (apps-only); the
  `build_syllabi.py` / `course_contents` coupling is fully removed (D7), so there is
  no syllabus open item.
- **O7. DECIDED for now** — per-instructor secrets via **env vars** (super-admin
  `ADMIN_PASSWORD` + `ADMIN_PASSWORD_YA`/optional `_PS`, §2.1/D2). The
  `password_hash`-on-`instructors` end-state (adds an argon2/bcrypt dep) remains the
  deferred recommendation.
- **O8. DECIDED** — **no** instructor/section CRUD UI (user-confirmed: "only two of
  us… no need to add sections for the semester," D10). The 2 instructors + 5 sections
  are fixed for the term, defined in the data files (§4) + synced; adding/editing a
  section or instructor is a data-file edit + re-sync (no migration). The read-only
  **"my sections"** admin view is **optional/deferred** (the user did not ask for it;
  the `quiz_change_log` + `cron_health` tables §5 cover observability). Cron
  observability stays minimal: structured logging + the audit-log table.
- **O9. DECIDED (E1) — auto-email is OUT of scope.** Access codes are shown on screen
  (§3.1), reminders are a manual DB export (§5b(b)/§4), and the cron paper trail is the
  `quiz_change_log` table (§5). There is **no email-domain / Resend open item** — a
  verified sending domain is no longer a dependency. Automated email is an explicitly
  optional future enhancement (§5b), not plumbed now.
- **O10. DECIDED (E2/E3/E4/E5)** — the **two-phase enrollment lifecycle** with the
  per-section `enrollment_open` flag (live-toggled per instructor, reversible), the
  **roster-authoritative** Phase 2 (roster overrides self-picked sections), the
  **flag-not-delete** `on_roster` reconciliation, and the **symmetric round-trip
  export/import** (no silent deletes; `--prune`-gated) are **decided**, not open. Wiring
  is in §3.1b/§3.2/§4.

## 11. Risks

- **R1.** Org rename breaks any existing invitation URLs / clone URLs students
  already have. Low now (pre-term) but verify zero student repos before rename.
- **R2.** Cross-app token in URL could leak via referrer/logs — mitigate with
  ≤60s expiry + immediate redirect that strips it.
- **R3.** Cross-app coupling — mitigated by **not** cross-reading tables at all: the
  read-shared core is served over the quiz app's HTTP API (`GET /api/sections`,
  `POST /api/resolve-code`, §3.4), so the in-class app keeps its `icw_`-only table
  isolation and only the setup site's pre-existing `students` write crosses a
  boundary. New residual coupling is a **runtime dependency** on the quiz app being
  reachable (the setup form's section list, the in-class session resolve) — mitigate
  with clear loading/error states (§3.1) and the click-time hand-off fallback (§3.4).
- **R4.** Data-driven sections + new SSO/section-scope/admin-scope logic touch
  many call sites and aren't covered by the existing suite — mitigate by keeping
  section ids stable AND adding the targeted tests in §8 step 3 (hand-off token,
  per-section close, admin scope, schedule consistency guard), not just leaning on
  the current vitest suite. **These tests only bite if they run:** the repo has no
  CI today, so the mitigation depends on wiring the minimal GH Actions workflow
  (§3.4) that runs `vitest` + the copy-sync guard on every push.
- **R6.** Apply-order coupling (§4/§7): an in-class/setup deploy against a DB
  missing the shared core + sync fails — mitigate by sequencing the core migration +
  sync first (§8 step 1) and documenting the dependency in SHARED.md.
- **R5.** Access-code distribution now relies on the student **seeing** the on-screen
  code (§3.1) rather than an email — risk: a student misses/forgets it. Mitigated by
  the auto-cache on first login (`pq_code`), the under-count DB export that lists every
  student's code (§5b(b)/§4) for the instructor to re-send manually, and the manual
  USC-Marshall email backstop. (Auto-email was removed because it can't reach
  `@usc.edu` reliably and breaks the ~300-student enrollment burst on a 100/day cap,
  §5b/E1; the earlier "Hobby can't hit all class times" cron risk is also retired —
  Hobby's 100 once-daily crons cover every section, §5/D8.)
- **R7.** Roster import sets `section_id` authoritatively — a malformed roster could
  mis-assign students. Mitigated by **upsert-by-email + no silent deletes** (default;
  `--prune`-gated, §4/E5), the `on_roster` flag for review instead of deletion, and the
  round-trip export to inspect before/after.
