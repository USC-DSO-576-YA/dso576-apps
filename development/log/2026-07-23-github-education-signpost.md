# 2026-07-23 — Signpost the "Join GitHub Education" prompt in setup

## Why

During laptop setup, students create a GitHub account with their USC email
(Stage 2). Because the email is a `.edu`, GitHub immediately surfaces a
prominent **"Join GitHub Education!"** banner and green **"Join GitHub
Education"** button on the home page the moment they finish signing up —
*before* they reach Stage 3, which is where the course actually walks them
through claiming that benefit. Verified live in Chrome on 2026-07-23: the
signed-in dashboard shows this banner, and `settings/education/benefits`
shows the matching "Start an application" flow that Stage 3 references.

Without a signpost, a first-timer can get sidetracked mid-Stage-2 — clicking
into GitHub Education, second-guessing whether they missed a step, or trying
to complete it out of order.

## What changed

`web/src/content/stages.ts`:

- **Stage 2 → `verify` step**: added a `note` telling students the
  "Join GitHub Education" banner/button they'll now see is expected, that they
  don't need to act on it here, and that Stage 3 covers it next — "just
  continue below."
- **Stage 3 → `apply` step**: added a lead-in sentence tying the GitHub
  Education application back to the "Join GitHub Education" offer they saw on
  their home page, so the two stages read as one intuitive stream.

Copy-only change; no structural/schema/behavior change. `npm test` (707 pass)
and `npm run build` green. Deployed via Vercel CLI and pushed to origin.
