# 2026-08-24 — Week 1 Gradescope submission link

## Outcome

- Added an optional, per-section/per-week `hw_weeks.gradescope_url`.
- Added a prominent `Submit on Gradescope` action to the `/hw` deadline panel.
- Added a Gradescope URL field to Admin Homework and included it in copy-to-other-sections.
- Canonicalized pasted instructor `/outline/edit` URLs to the student assignment root.
- Added authoring-schema and `seed_homework.py` support with omit/preserve and null/clear semantics.
- Configured Week 1 assignment `8455924` for `ya_a`, `ya_b`, and `ya_c` in migration 202621.

## Safety decisions

- Only HTTPS `gradescope.com` assignment URLs are accepted.
- Student payloads receive the assignment root, never an instructor editing path.
- A database check constraint rejects unsafe or noncanonical direct writes.
- The CTA is absent when the field is NULL; there is no disabled or guessed link.

## Deployment order

Apply `db/migrations/202621_homework_gradescope.sql` before deploying the web
change. The new web code selects the column on every homework read, so deploying
against the old schema would make `/hw` and Admin Homework fail.

## Verification

See the final commit for the focused/full test and build results. Production DB
migration and Vercel deployment require the corresponding operator credentials.
