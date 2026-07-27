# 2026-07-27 — Setup-page reorg + /hw clone hand-holding (Peng wave)

Peng directive: "People need hand-holding for anything terminal." Setup must be
easy to read/follow with the exact command, where to be, what success looks
like, and what to do on failure.

## What changed

**Required setup flow reordered to 9 chapters** (`web/src/content/stages.ts`,
`getStages`):
1. Start here · 2. Meet your computer (NEW hands-on `mkdir ~/dso576` →
`cd ~/dso576` → `pwd` check, per-OS expected path) · 3. Create GitHub ·
4. Claim AI benefits (kept REQUIRED, Peng's call) · 5. Install core software ·
6. Set up Python/AI — rewritten around the PUBLIC setup TEST repo
(`pengshi-usc/dso576-setup-test`): `cd ~/dso576` → pwd → `git clone …` →
`cd dso576-setup-test` → pwd → `uv sync` (warns ~1 min) → `uv run hello.py`
(quotes the SUCCESS line) · 7. Check everything works — `bash check_setup.sh`,
all-PASS expected, each FAIL names the step to redo · 8. Sign in & find your
course material (optional SignInCard + "your home base is /hw", NO repo
names) · 9. Pre-Course Survey (moved here, now the LAST required step).

**Cut steps:** removed the `download-file` (Downloads-folder explainer) step —
not used during terminal setup. Removed the old Streamlit test step in the
verify stage (test repo has no Streamlit; `check_setup.sh` covers the tools).
Survey moved from just-after-GitHub to the end.

**Optional add-ons → `/setup/extras`** (new route
`web/src/app/setup/extras/page.tsx`) via `getExtras(os)` in `stages.ts`. The
required stepper no longer has any `optional` stage — finishing `/setup` = done.
Linked from `OnboardingComplete` + both Pathway end-notes.

**site.ts:** removed `REPO_URL`/`REPO_CLONE`/`REPO_FOLDER` (+ CONFIRM-BEFORE-TERM
comments); added `SETUP_TEST_REPO`/`SETUP_TEST_REPO_URL`/`SETUP_TEST_REPO_CLONE`/
`SETUP_TEST_FOLDER`. Kept `BRIGHTSPACE_URL`.

**AccountStep:** dropped all clone-command rendering — it's now sign-in only
(optional). Test repo lives in Stage 6; course repos on `/hw`. `jumpToAccount`
in Pathway retargeted to the `course-material` stage.

**/hw clone block** (`HomeworkView` `WeekView`): now a stepwise copy-paste block
— `cd ~/dso576` → `pwd` check → `git clone <url>` → `cd <repo>` → `code .` —
with per-line copy buttons (local `CmdLine`; can't import setup's CommandBlock
across the component-layer boundary). Kept View-on-GitHub + Download-ZIP +
private-week note. Repo folder derived from `clone_repo`. New `hw-cmdline*` CSS.

**WEEK_SLUGS** (`web/src/lib/hw/homework.ts`): canonical 1-indexed slug map
(source: `../course_contents/modules/`) + `weekSlug(n)`. AdminHomework's repo
field now shows a per-week placeholder `e.g. USC-DSO-576-PS/<slug>` + a hint; no
auto-fill.

**Docs:** OVERVIEW `/setup` row rewritten + new `/setup/extras` row + Setup-stages
routing row; OPERATIONS §3 (slug convention + WEEK_SLUGS location, week-1 repos
exist, future weeks = create `<org>/<slug>` + set clone_repo) and §4.5 (test repo
exists/verified, no more CONFIRM constant, setup clones no course repo);
ARCHITECTURE §? public-setup line de-referenced from the week-1 course repo.

**Tests:** `stages.test.ts` rewritten (survey is last; account step in
`course-material`, non-essential; Stage 6 clones the TEST repo; Stage 7 runs
`check_setup.sh`; no optional stage; make-folder present).
`HomeworkView.parts.test.tsx` updated for the stepwise block.
`homework.test.ts` gains a WEEK_SLUGS test.

## Gate
`cd web && npm test` → 830 passed / 1 skipped. `npm run build` green
(`/setup/extras` prerendered).
