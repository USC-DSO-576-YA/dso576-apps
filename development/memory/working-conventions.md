---
name: working-conventions
description: How Peng wants agents to work on DSO-576 (commits, delegation, review gates, branches, environment)
metadata:
  type: feedback
---

# Working conventions (Peng)

- **Commit + push at every checkpoint**, unprompted (a settled design round, a
  completed batch, a milestone). Stage **targeted paths** (`git add <paths>`),
  never `git add -A` — parallel agent sessions leave WIP in the shared tree
  (a staging overlap swept files into the wrong commit on 2026-07-30; nearly
  again on 2026-07-24).
- **No worktrees, no feature branches**: Peng works solo — edit `main`
  (dso576-apps) / `master` (course_contents) directly and push there.
  `.claude/settings.json` opts background sessions out of worktree isolation.
- **Delegate bounded edits to subagents**; keep the main context for the
  design conversation. **Sonnet** for mechanical edits and UI testing, **Opus**
  for quiz/content generation and judgment-heavy work. **Never spawn Fable
  subagents** — Peng reserves Fable for the main conversation (token cost).
- **Review-gated artifacts**: significant designs/specs/banks get 3–4
  independent review agents with DISTINCT adversarial lenses, grounded in the
  actual repo files, then a consolidated revision and a verification pass,
  before use. This catches real defects every time it runs.
- **Environment**: Linux Chrome extension works for browser QA but can wedge
  mid-session (clicks/screenshots time out; fresh tabs recover) — if it
  crashes, switch to the Mac browser. **`resize_window` is a no-op on the
  Linux box** — it reports success while the WM keeps the window at 2560px
  (confirmed 2026-08-14 via `window.innerWidth`), so *narrow-viewport QA is
  not possible there*: use the Mac browser for mobile checks, and always
  confirm a resize with `innerWidth` before trusting a "mobile" screenshot.
  Deploys via Vercel CLI (`cd web &&
  npx vercel deploy --prod`); prod DB ops via `psql "$DATABASE_URL"` /
  seeder with repo-root `.env` sourced.
- **Agents write findings to FILES, not just return messages** (Peng,
  2026-08-17: "Your agents often end without messaging you back. Make them
  dump audit results in files. That is more robust."). Give every review or
  audit agent an explicit output path (`/tmp/<topic>/<agent>.md` is fine) and
  tell it to APPEND as it goes rather than hold everything to the end — then
  the work survives an agent that finishes without reporting, and the
  orchestrator can read partial results while the agent is still running.
- **Every URL a student sees is a link** (Peng, 2026-08-18: "That url should
  be a link. As with all url's"). In setup/help content that means writing the
  scheme — `https://…` — because `RichText` autolinks bare http(s) URLs and
  renders them without the scheme, so the visible text is unchanged. Do NOT
  linkify scheme-less domains: this content is full of `check_setup.sh`,
  `hello.py`, `install.ps1` and `you@email.com`, and `.sh`/`.py` are real
  TLDs. `[text](url)` works when the link text should differ. Pinned by tests
  in `web/src/components/setup/RichText.test.tsx`.
- **"Fresh pass finds nothing" is the finish line for UI work** (Peng,
  2026-08-17). Not "I fixed the list" — fix, deploy, then walk the whole thing
  again from a clean state, and keep going until a full pass turns up nothing.
  Expect two or three rounds; each round's fixes introduce their own defects
  (a caption with markup in a raw-rendered field, a step inserted in the wrong
  order, a URL inside `**bold**` that stopped linking).
- **Memory location rule (2026-07-30)**: durable agent memories are written
  as repo files (this directory, or course_contents/AGENT_MEMORY.md) so
  they're versioned and readable on any machine; local ~/.claude memory holds
  only an index of pointers.
