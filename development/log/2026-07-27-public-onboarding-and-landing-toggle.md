# 2026-07-27 — Public onboarding + admin landing toggle

Peng's 2026-07-27 amendments to the FERPA cutover: make `/setup` fully public
and code-optional, add a Pre-Course Survey step, let git clone happen without
sign-in, and add an admin-toggleable signed-out landing page. Builds on the
already-uncommitted phased-landing work (`isSetupLandingWindow` in `term.ts`).

## What changed (web/)

- **/setup is code-optional.** `components/setup/AccountStep.tsx` reworked: the
  clone command (the week-1 PUBLIC repo) now shows to EVERYONE; sign-in is
  offered ("Have your code? Sign in now") + a "No code yet? That's fine" note,
  never a gate. `content/stages.ts` account-step copy reframed; the setup
  landing summary + `OnboardingComplete` copy handle the no-code path.
  Completion was already device-local (`lib/setup/progress.ts`), so nothing
  gated on a session — confirmed, no setup API route requires auth.
- **Pre-Course Survey stage** added to `content/stages.ts` right after the
  GitHub-account stage (renumbered stages 3–7); new `BRIGHTSPACE_URL` in
  `content/site.ts`; also surfaced in `content/help.ts`.
- **/hw signed-out pointer** to `/setup` ("New to the course? Start with Setup —
  no code needed") above the sign-in card (`components/hw/HomeworkView.tsx`).
- **Admin landing toggle.** New `lib/core/settings.ts`: `getLandingMode()` /
  `setLandingMode()` over `app_settings.landing_mode` (missing = "auto") + the
  pure `resolveLandingPath(mode, now)` resolver. `app/page.tsx` resolves the
  signed-out redirect through it. New `POST/GET
  /api/admin/settings/landing` (requireAdmin, enum-validated, any admin scope).
  Overview tab gains a three-option segmented control showing what Auto resolves
  to today.
- **Dead CSS swept** from `styles/setup.css` (`.account-form`, `.account-hint`,
  `.account-err`, `.account-saved .result`, and `.account-steps` orphaned by the
  AccountStep rewrite).

## Tests

- `lib/core/settings.test.ts` (resolver + enum guard), `api/admin/settings/
  landing/route.test.ts` (auth, enum validation, default auto). Updated
  `content/stages.test.ts` (code-optional account step + survey stage).
- `cd web && npm test` → 86 files, 824 pass / 1 skip. `npm run build` green.

## Docs

OVERVIEW (landing row + URL map + code-map row), ARCHITECTURE (landing
paragraph), DATA_MODEL (+`app_settings` row, count 19→20), OPERATIONS (new §2a
Landing page control; §4.5 public setup + Pre-Course Survey; §9 naming),
CLAUDE.md (table count). schema.sql/migration 202615 were already in the tree.

## Left for Peng

- Confirm/update the week-1 public repo constants in `content/site.ts`
  (`REPO_URL`/`REPO_CLONE`/`REPO_FOLDER`) — currently last term's placeholder.
- Confirm `BRIGHTSPACE_URL` (defaults to the Brightspace home) and create the
  **Pre-Course Survey** on Brightspace before the site goes live.
- Not committed (per instructions).
