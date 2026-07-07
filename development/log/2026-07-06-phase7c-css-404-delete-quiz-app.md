# 2026-07-06 — Phase 7c: CSS consolidation, custom 404, delete practice_quiz_demo

Plan: `development/shared/CONSOLIDATION_PLAN.md` §7 (design system) + §10 phase 7
(final piece). All work in `web/` + repo root; no DB changes, no deploys.

## 1. CSS merge (de-duplication, not a redesign)

Line counts (`web/src/styles/`):

| file           | before | after | change |
|----------------|-------:|------:|--------|
| tokens.css     |     62 |    65 | +3 new tokens (`--bad-bg`, `--code-fg`, `--gold-ink`) |
| base.css       |    161 |   175 | +global `.muted/.small/.error/.good` text utilities |
| chrome.css     |    221 |   226 | +44px mobile session-cluster targets |
| components.css |    240 |   374 | +“Work-area controls” shared block, +`.notfound-code`; −dead `.soon` |
| quiz.css       |    438 |   356 | −card/button/textarea/choice/toast dupes (moved to shared block) |
| class.css      |    172 |    83 | −same dupes; keeps only class-only widgets |
| setup.css      |    984 |   981 | −scoped `.muted` dupe; token swaps |
| hw.css         |    181 |   181 | token swap only |
| me.css         |    373 |   381 | +44px mobile dismiss target; token swaps |
| admin.css      |    825 |   806 | −scoped utilities, −dead `.admin-stub`; token swaps |
| **total**      | **3657** | **3628** | duplication eliminated structurally (see below) |

What was actually deduped (≈200 lines of per-area re-declarations removed,
replaced by ONE shared source of truth):

- **`.work-area` shared block** (components.css): the legacy quiz/in-class look
  for plain `<button>/<textarea>/.choice/.toast/.card/.spread` markup was
  declared twice (quiz.css + class.css, drifting copies). Both page wrappers —
  and the two admin question previews — now carry `work-area` alongside their
  area class (`container work-area quiz-area` etc.); per-area deltas kept:
  textarea min-heights, quiz reveal states, class timer/waiting/identity.
  Unified in passing (light polish): choice hover = `--panel` in both areas,
  `.spread` wraps in both, one toast shadow.
- **Global text utilities** `.muted .small .error .good` in base.css — were
  re-scoped per area (quiz/class/admin/setup/help). `.small` normalized to
  `var(--fs-2)` (was 0.85rem ≈ 14.45px in quiz/class).
- **New tokens** replacing drifted hardcoded hex:
  - `--code-fg` — code-block foreground was `#e2e8f0` (quiz), `#f3f1ea` (hw),
    `#f3efe7` (setup); now one value (`#f3efe7`).
  - `--bad-bg` — light-red backgrounds were `#fdecea/#fff6f6/#fff0f0/#ffe0e0`
    across signin/admin/timers; now one value.
  - `--gold-ink` (`#4a3b00`) — the only legal text color on gold surfaces
    (skip-link, topbar sign-in button, class timer). Gold itself is still never
    text-on-white (verified: only cardinal/gold-ink text on gold backgrounds).
  - `.dot-getting-by` `#b58900` → `var(--warn)`; enroll pills → `--good-bg`/`--bad-bg`.
- **Bugs fixed while tokenizing**: `.admin-importcard textarea` referenced
  nonexistent `var(--mono, …)` → `var(--font-mono)`; `.admin-stat-num` dropped
  the stale `, 2rem` fallback on `--fs-6`.
- **Dead selectors deleted** (audited: every class in CSS grepped against
  src/**/*.tsx|ts): `.admin-stub` (never rendered), `.home-card .soon` (badge
  removed from landing). Everything else is live — the only non-literal names
  are Prism runtime tokens (`.token.keyword` …) and the dynamic
  `report-${status}` rows, both confirmed generated at runtime.

The raw total moved only −29 lines because the extraction is fully commented
and one-declaration-per-line; the *duplication* (double-maintained rules) is
gone, which was the point. 6-step type scale + token usage verified; setup.css
keeps its intentional in-between sizes (ported walkthrough design).

## 2. Custom 404

`web/src/app/not-found.tsx` — branded server component styled with existing
tokens/components: dim oversized “404” (Fraunces, cardinal), hero copy noting
links may predate the consolidation, `home-cards` to /, /quiz, /class, /hw,
/calendar, /me, and a help-page line. `+ .notfound-code` in components.css.
Build emits `/_not-found` statically.

## 3. Landing polish (§3 verify)

Hero + inline SignInCard signed out ✓, live-class self-promotion ✓, admin card
(both states) ✓, setup nudge + help line ✓. One gap fixed: the **/me card
still said “Coming soon”** (stale since phase 6) — badge removed, copy now
“Profile, weekly check-in, quiz history, and repos.” (same copy on the 404).

## 4. Deleted the last old app

- Env safety check first (key NAMES only, values never printed): repo-root
  `.env` is a strict superset of `practice_quiz_demo/.env` — all 11 keys
  present (ADMIN_PASSWORD[_PS|_YA], ANTHROPIC_API_KEY, CRON_SECRET,
  DATABASE_URL, GITHUB_PAT, NEXT_PUBLIC_SUPABASE_URL, OPENROUTER_API_KEY,
  SESSION_SECRET, SUPABASE_SERVICE_ROLE_KEY) plus GITHUB_PROVISION_TOKEN,
  GITHUB_REPO_OWNER, GITHUB_TEMPLATE_REPO. Nothing appended.
- `git rm -r practice_quiz_demo/` + wiped untracked leftovers from disk
  (.env, web/.env.local, node_modules, .next, .vercel, tsbuildinfo).
- `.github/workflows/ci.yml`: matrix removed entirely — single `web` job
  (install → test → build, node 20, npm cache) + unchanged `scripts (python)`
  job; stale header comment rewritten.

## 5. Accessibility sweep

Already in place from earlier phases (verified): gold focus-visible rings
(base.css, gold-on-cardinal in the top bar), `prefers-reduced-motion` global
kill-switch + per-animation gates, skip-to-content, `.sr-only`, aria-live on
SaveIndicator / class countdown announcements / copy buttons, role=status on
loading + notices, quiz toasts role=alert/status. Added this phase: 44px
mobile touch targets for all work-area buttons, the topbar whoami/sign-in
pills, and the check-in-nudge dismiss.

## Verify

- `npx vitest run` — **378 passed + 1 skipped** (39 files) ✓ (unchanged)
- `npx tsc --noEmit` ✓
- `npm run build` ✓ (all routes incl. `/_not-found`)

Not committed (per task). Next: phase 8 (docs).
