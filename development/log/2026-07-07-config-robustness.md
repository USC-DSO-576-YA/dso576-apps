# 2026-07-07 — configuration robustness (term + instructor ids)

Batch goal: make "next Fall" and "third instructor" one-line config changes
instead of a hunt for hardcoded `2026` / `'ps' | 'ya'` literals.

## What changed

- **`web/src/lib/core/term.ts`** (new): `TERM_FALL_YEAR` + `TERM_START_ISO`,
  the ONE term-config spot. `hw/currentWeek.ts` now imports (and re-exports)
  `TERM_FALL_YEAR` instead of defining it. `core/term.test.ts` asserts every
  date in the quiz fallback `SCHEDULE` (lib/quiz/schedule.ts) sits in
  `TERM_FALL_YEAR` — bumping term.ts without updating the fallback/CSV is now
  a loud test failure instead of a silent Fall-2027 mis-inference.
- **`web/src/lib/core/instructors.ts`** (new): `INSTRUCTOR_IDS = ['ps','ya']`,
  `InstructorId`, `isInstructorId`, `adminPasswordEnvVar` (→
  `ADMIN_PASSWORD_<ID>`). Rewired to derive from it:
  - `auth/session.ts`: `AdminScope = 'all' | InstructorId` (new exported
    type), cookie scope validation via `isInstructorId`, and
    `checkAdminCredentials` username→env mapping (loop, not if/else chain).
  - `core/preview.ts`: `PreviewOwner = InstructorId`, `PREVIEW_OWNERS =
    INSTRUCTOR_IDS`, `isPreviewOwner = isInstructorId`.
  - `api/admin/preview/owner.ts`: super-admin default owner =
    `INSTRUCTOR_IDS[0]` (was literal "ps").
  - `components/admin/PreviewBar.tsx`: the "As" picker maps over
    `INSTRUCTOR_IDS`.
  Adding a 3rd instructor = one array entry + `ADMIN_PASSWORD_<ID>` env +
  the `instructors` DB row.
- **`quiz/schedule-db.ts`**: using the code `SCHEDULE` fallback (empty DB
  track) now `console.warn`s — canonical is `quiz_schedule`; running on the
  fallback should be visible.
- **`web/package.json`**: `engines: { node: ">=20" }` (CI runs 20, local 24).

## Tests

- New `auth/session.test.ts` (readAdminSession scope validation +
  checkAdminCredentials, looped over `INSTRUCTOR_IDS` with mocked env),
  `core/term.test.ts` (term/SCHEDULE drift guard), `quiz/schedule-db.test.ts`
  (getScheduleRows: DB path, fallback+warn, skip+warn; mocked DB).
- Extended `core/preview.test.ts` (owners derived from `INSTRUCTOR_IDS`).
- Scoped suites green (89/89); `npm run build` green. 4 failures in
  `core/github.test.ts` / `api/setup/provision/route.test.ts` are another
  agent's concurrent in-flight work on `core/github.ts` (untouched here).
- Dead-code sweep: no ESLint config exists; `tsc --noUnusedLocals` over the
  repo found zero unused declarations — nothing to remove.

## Docs

- `docs/ARCHITECTURE.md`: §1 core inventory (+term, +instructors), §2 scope
  union/credential mapping now noted as derived, §4 new "configured ONCE"
  invariant.
- `docs/OPERATIONS.md`: new §14 — next-term checklist + adding-an-instructor
  note.
- `docs/EXTENDING.md` §2.6: rewritten to point at `INSTRUCTOR_IDS` (the old
  "extend the scope union + mapping" instructions are obsolete).

## Decisions

- No `TERM_LABEL` in term.ts — nothing in the app renders a term label today
  ("do not invent config nobody reads"); add it when a reader exists.
- `core/sections.ts`'s looser `AdminScope = 'all' | string` left as-is: it
  scopes by DB `instructor_id` values (data-driven on purpose); the strict
  union lives at the session boundary where cookies are minted/validated.
