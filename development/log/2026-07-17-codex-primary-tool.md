# 2026-07-17 — Codex becomes the primary AI tool; Copilot demoted to completions

## Why

GitHub Copilot's student offering became weak after its API-usage pricing
change. The course now centers on OpenAI Codex (via USC's ChatGPT Edu), with
a free backup: OpenAI's $100 student Codex credits, claimed on a personal
(non-USC) ChatGPT account (USC emails belong to the Edu workspace). Ladder:
Edu account first → student credits → $20/month ChatGPT plan if both run out
(reasonable in a no-textbook course; careful usage may avoid it). Copilot
stays only for the free in-editor completions via GitHub Education; Claude
Code remains an optional paid alternative but instruction focuses on Codex.

## What changed (content only — no behavior/schema)

- `web/src/content/stages.ts`
  - Stage 3 retitled "Claim your free student AI benefits"; now covers GitHub
    Education **and** two new essential steps: `chatgpt-personal` (create
    personal ChatGPT account with non-USC email) and `codex-credits` (claim
    $100 / 2,500 credits at chatgpt.com/codex/students/ — expire 12 months
    after grant, claim during setup in case the promo ends).
  - Stage 5: dropped the GitHub Copilot CLI install (Copilot's role is the
    VS Code extension's completions only); Codex CLI is the one AI CLI.
    `signin-ai` explains the Edu-first → credits → $20/month ladder.
  - Extras: Claude Code reframed as an alternative to the $20/month ChatGPT
    upgrade (ChatGPT's $20 tier has more generous Codex usage).
  - `ESSENTIAL_IDS` += `chatgpt-personal`, `codex-credits`.
- `web/src/content/glossary.ts` — GitHub Education def scoped to completions;
  added "Codex" and "Codex student credits" terms.
- `web/src/content/help.ts` — new `codex-limits` entry (hit usage limit →
  switch to personal account / credits / upgrade).

Syllabus counterpart updated in `dso576-course-contents` (syllabus.md +
build_syllabi.py resynced, both docx/pdf rebuilt).

Also: CLAUDE.md / docs/OPERATIONS.md wrongly named the Vercel project
`dso-576`; the real project is `dso576` (no hyphen). Fixed. (Linking with the
wrong name created an empty duplicate project `dso-576` under
peng-shi-s-projects — delete it in the Vercel dashboard; CLI deletion was
blocked by permissions.)

## Follow-up (same day): no bare headers in expert mode

Expert ("Show all commands") mode dropped every step's `body`, so body-only
steps ("If the email check doesn't work", "Use your USC email", "Sign in to
the AI assistants", "Close and reopen PowerShell", "You're ready", …)
rendered as bare headers. `Pathway.tsx` StepView now keeps the body in expert
mode for steps with no commands and no widget — command steps stay a terse
digest. Guarded by new `web/src/content/stages.test.ts` (asserts every
expert-visible step renders content beyond its title, all three OSes).
Verified mac + windows expert tracks in Chrome on the preview, then shipped.

## Verification

`npm test` 701 passed; `npm run build` green; deployed to production via
Vercel CLI and eyeballed /setup.
