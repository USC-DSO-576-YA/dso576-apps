# 2026-07-08 — Instructor name fix + unified signup section picker

Two related student-facing fixes, per Peng.

## Instructor name: "Ali Mohammadi" → "Alimohammadi"

Yeganeh's last name is one word, Alimohammadi — not "Ali Mohammadi".

- `data/instructors.json` (id `ya`) corrected to "Yeganeh Alimohammadi".
- **Live DB** updated by running `scripts/import_core.py` (upsert keyed by id);
  verified with `export_core.py` — `instructors.name` for `ya` now reads
  "Yeganeh Alimohammadi".
- Two test fixtures updated (`web/src/lib/quiz/adminStatus.test.ts`,
  `web/src/lib/hw/homework.test.ts`).
- NOT touched: the historical migration `db/migrations/202609_multi_instructor.sql`
  still shows the old (and separately typo'd "Yegane") string — it's applied
  history, not the live DB, and rewriting applied migrations is against
  convention. The live table is the source of truth and is now correct.

## Signup section picker: match the setup pathway

The inline sign-in card (`web/src/components/shared/SignInCard.tsx`, the "I'm
new — get my access code" flow that gates every tab) had a single Section
dropdown that rendered `label` + ` — ${instructor_name}`. Because each
section's `label` already bakes in the instructor's first name
("Yeganeh — Mon/Wed 11:00am"), options read
"Yeganeh — Mon/Wed 11:00am — Yeganeh Alimohammadi" — the name twice.

The setup pathway's `AccountStep` already does this right: a **Professor**
dropdown, then a **Section** dropdown scoped to that professor showing only the
meeting time. Adopted that same structure in `SignInCard` (professor state +
`forProfessor` filter + `formatMeeting`), so the picker is now consistent
everywhere and a section option never repeats the instructor name.

Added `SignInCard.test.tsx` (first test for this component): enters the "I'm
new" flow with a stubbed `/api/sections`, asserts the two dropdowns, the
professor-gating of the section select, and that section options show the
meeting time only (no repeated instructor name).

Root cause worth noting for later: the redundancy exists because section
`label` strings hand-write the instructor's name even though `instructor_id`
is a separate field. `sectionDisplay()` in `content/site.ts` is dead code and
would double the meeting time if used. A future cleanup could drop the
"Name — " prefix from the labels entirely.

Verified: `npm test` (701 passed, +3 new) + `npm run build` green; deployed to
production.
