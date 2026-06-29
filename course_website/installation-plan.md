# DSO-576 Setup & IT Help Website — Interface & Build Plan

> **Status:** ✅ BUILT & DEPLOYED (v4). Live at **https://dso576-setup.vercel.app** (public, no login). Built with Next.js. **§1b is the authoritative UX spec (v4: walk-through default with click-to-expand chapters + an expert "all commands" switch). §5–§8 describe the superseded v1 layout.** v2 = four-agent review; v2.1 = instructor decisions (§15); v3 = first declutter pass. Source in `apps/course_website/`.
> **Deliverable:** A public, interactive, zero-prerequisite website that walks a student with *no computer experience* through every install in the syllabus, helps them create a GitHub account and join GitHub Education, and serves as the course's one-stop IT-help hub. Deployed to the public Internet via Vercel so students who **cannot yet access Brightspace** can use it from a single shared link.

---

## 1. Context — why we're building this

- The syllabus (`syllabus.md` §"Technological Requirements") tells students to install VS Code, **uv**, **git** + **GitHub CLI**, join **GitHub Education**, and set up **OpenAI Codex**. School-provided assistants are **Copilot, Codex, and Gemini**; **Claude Code** is optional. A database (PostgreSQL/Supabase) and Gemini are "set up in class." Today the syllabus points students to *"a detailed, step-by-step guide on Brightspace."*
- **Problem:** Most incoming MSBA students **don't have Brightspace access until the term starts** (or are still being added), and many have **zero command-line experience** — some struggle even to download a file and find it again. A linear Markdown handout (`student-setup-guide.md`) exists but is long, dense, and assumes the reader can self-navigate.
- **Outcome we want:** One friendly URL anyone can open with no login. A student picks their operating system, then is walked one tiny step at a time — copy-paste commands, "what you should see," and an "it didn't work?" escape hatch on every step — until their laptop is fully ready. The same site grows into the course's **IT-troubleshooting hub** the instructor extends all semester.
- **Replaces:** the Brightspace reference in the syllabus's tech-requirements section becomes a link to this site. (Brightspace will *also* link to it; the site is the source of truth for setup.)

**Canonical content already exists** in `student-setup-guide.md` (the full per-OS command set, package list, verification script, troubleshooting, Claude Code notes). This site **restructures that proven content** into an interactive, progressively-disclosed experience — it does not invent new install steps. The Markdown guide stays as the printable/instructor reference; the website becomes the student-facing front door.

---

## 1b. CORE UX MODEL — walk-through default + expert switch (v4, authoritative)

> Evolution of feedback: v1 (collapsible stepper) was too busy; v3 made everything a flat single scroll, which was **overwhelming — too much info at once**. v4 is the keeper: **progressive disclosure by default (expand as you click, one chapter at a time), with a switch to an all-commands view for experienced users.** No upfront gate. The model below is the one to build/one-shot.

**No gate. Default to the walk-through.** Opening `/setup/[os]` lands directly in **Walk-through mode**. A small top-bar link offers the switch; the choice is saved in `localStorage` (`dso576:mode` = `walk`|`expert`, default `walk`).

**Walk-through mode (DEFAULT — never overwhelm):**
- Chapters render as an **accordion: one chapter open at a time.** All others collapse to a single header row (number + title + `+`). Clicking a header opens it and closes the rest. The first chapter is open on load. A chapter's number badge turns into a **green ✓** when all its essential steps are checked.
- An open chapter shows its handful of steps: **heading → command(s) with Copy → inline "You'll see: …" line.** Deeper help is **click-to-expand**: a muted "Why this step?" and "Didn't work?" `<details>` per step (closed by default).
- **Essential steps get a checkbox on the RIGHT of the step heading (a box that fills green ✓ when done), and a top progress bar — "X of Y key steps done."** Only must-do actions are flagged `essential` (≈14–15/OS: account, education, each install, gh login + git config, uv/AI tools/extensions/clone/sign-in, the two verify-it-works steps). Reading/explainer steps have **no** checkbox, to avoid clutter. This is so students don't skip something important. (Expert mode shows no checkboxes.) Progress persists per-OS in `localStorage` via `loadDone`/`saveDone`; essential flags are set by id in `getStages` (`ESSENTIAL_IDS`).
- At the bottom of each open chapter, a **"Next: <chapter> →" button** opens the next chapter and smooth-scrolls to it — this is the "walk."
- Includes the `beginnerOnly` chapters/steps (orientation, terminal, password/"reopen terminal" reassurances) — the careful path is the default. Git setup includes `gh auth setup-git`, `git config --global user.name/user.email`, and `init.defaultBranch main`.

**Expert mode (the switch — "experienced? show all commands"):**
- **Flat single scroll**, all chapters expanded, condensed: **heading → command → inline result.** No per-step body, no "Why this step?". **Skips the `beginnerOnly` chapters/steps.** For someone who just wants to copy down the list.

**Switching:** top-bar link toggles modes instantly (`walk` ⇄ `expert`) and persists. Same `getStages(os)` content feeds both; the renderer filters `beginnerOnly` only in expert mode. Files: `components/Pathway.tsx` (both renderers + accordion state + Next), `content/stages.ts` (`beginnerOnly` flags), `lib/progress.ts` (`loadMode`/`saveMode`).

**Declutter rules (BOTH modes) — keep it calm and professional:**
- **No decorative emoji anywhere** (no ⏱️🆓📋😟🎉👋🛠️📖, no penguin/OS glyphs).
- **No floating "Stuck?" FAB.** Help lives in the header link and the footer HelpDesk line; the AI-debug recipe lives at the top of `/help`.
- **No red numbered circles** for chapters — use a plain cardinal numeral + a thin gold underline as the chapter divider.
- **Notes** = quiet cardinal **left-border**, white background (never a full gold fill, no 💡).
- **One muted status pill** only ("detected", "optional") — no gold pills, no "looks like yours".
- Instruction sits **directly above its command**; expected output sits **directly below it** (inline, never hidden).

Content data carries `beginnerOnly?: boolean` on both `Stage` and `Step` so the same `getStages(os)` source feeds both flows; the renderer filters by level. Files: `components/Pathway.tsx` (gate + both renderers), `content/stages.ts` (flags), `lib/progress.ts` (`loadLevel`/`saveLevel`).

---

## 2. Design principles (the four review lenses, baked in)

1. **Efficiency** — fewest clicks/commands to a working laptop. Auto-detect OS; smart defaults; one command per card but **few top-level chapters**; account steps run **concurrently** with the slow installs instead of blocking them; a single global **Beginner-mode toggle** instead of per-card depth controls.
2. **Accessibility for absolute beginners** — no jargon (every unavoidable term has a tap-to-define tooltip); assume the student has never used a terminal or downloaded/located a file. Plain-language **Grade-8 reading level**, big fonts, high contrast, short embedded videos/GIFs **with static-screenshot fallbacks**.
3. **Comprehensiveness** — one stop for *all* course IT: installs, GitHub account + Education, **all four AI tools (Copilot, Codex, Gemini, optional Claude Code)**, ChatGPT-EDU access, the database, app deployment, and an extensible troubleshooting hub the instructor adds to over time.
4. **Navigation ease / no overwhelm — works for the whole range of students.** **Progressive disclosure**: one concept per screen; details behind accordions revealed a part at a time. The **chapter stepper doubles as a jump menu** so an experienced student skips straight to the one tool they need (terminal/download help is skippable in a single click), while a beginner just presses "Start" and goes top-to-bottom. A persistent **Stage X of N** stepper; silent **resume**; a "Stuck?" helper that never costs you your place. The whole effect is achieved with **very few buttons** — the stepper is the navigation, and one "detailed help" switch covers the beginner/expert split.

---

## 3. Recommended tech stack & deployment

| Choice | Decision | Why |
|---|---|---|
| Framework | **Next.js 15 + TypeScript, App Router** | Matches the existing `apps/practice_quiz_demo/web` app — same conventions, Vercel-native, fast static pages. |
| Styling | **Plain CSS with CSS variables** (no Tailwind) | Mirrors the existing app; lightweight; easy to hand-tune for accessibility. |
| Content model | Install steps & FAQ authored as **typed data (TS/MDX) in `/content`** | Lets the instructor add troubleshooting entries by editing one structured file; no React knowledge needed. |
| State | **`localStorage`**, keyed **per-OS**, for chosen OS, Beginner-mode, and checkbox progress | No backend, no login — anyone with the link uses it instantly. Resume where you left off; switching OS never wipes the other OS's progress. |
| Hosting | **Vercel (via Vercel MCP)**, public project, no auth | Single shareable URL; instant deploys on push. Optional custom domain later. |
| Analytics | **Vercel Web Analytics — enabled** (`@vercel/analytics`, ~2 lines) | Privacy-friendly; shows where students drop off. Low-effort, so it's in. |

**Folder:** new top-level `apps/course_website/` (Next.js app). Node/Next artifacts already covered in `.gitignore` (`node_modules/`, `.next/`, `.vercel`).

---

## 4. Visual layout & branding

- **Official USC color scheme, light theme.** USC's two core brand colors are **Cardinal `#990000`** (primary) and **Gold `#FFCC00`** (secondary/accent), on a warm-white background (`#FBFAF8`) with white cards. This is its own identity — it deliberately does **not** match the practice-quiz app (whose colors may change later). Friendly for nervous beginners and high-contrast-friendly. Note: USC gold on white fails AA for *text*, so gold is used only for fills/highlights/borders, never small text; cardinal carries the readable accents. Status colors: green = done, amber = waiting (e.g., GitHub Education pending), red = error. Dimmed/future steps still meet **WCAG AA contrast**.
- **Generous whitespace, large rounded cards, soft shadows.** Body text ≥17px, line length ~70ch. System/`Inter` sans-serif; commands in monospace.
- **Every command sits in a "command card"** with a one-click **Copy** button (visual "Copied!" **and** an `aria-live` announcement for screen readers), an OS badge, and a collapsible "What you should see."
- **Iconography:** OS logos on the picker; a checkmark per completed step; friendly milestone tone ("🎉 You did it!") — every decorative emoji carries an `aria-label`.
- **Mobile-first responsive.** Desktop: left progress rail. Mobile: slim top progress bar + **one** sticky bottom button ("Next ▸"); the "Stuck?" helper becomes a floating top-corner icon so the two never collide in the thumb zone.

---

## 5. Information architecture (site map)

Consolidated from 11 stages to **7 chapters + an optional add-ons chapter**. Each chapter is a short sequence of **one-command step cards** (so fewer chapter-to-chapter clicks, but never a wall of commands on one screen).

```
/                     Landing — welcome + OS picker (auto-detect) + "resume?" banner
/setup/[os]           Guided pathway for mac | windows | linux (chapters/steps routed inside)
   ├─ Stage 0  Orientation — what we'll do, ~30–40 min, reassurance
   ├─ Stage 1  Meet your computer — terminal, copy/paste, downloading & finding a file,
   │             the "invisible password" & "reopen the terminal" ideas (taught once, up front)
   ├─ Stage 2  Create your GitHub account (web)
   ├─ Stage 3  Start GitHub Education — kick off the application, then KEEP GOING (non-blocking)
   ├─ Stage 4  Install the core software (VS Code, git, gh, Homebrew/winget) + sign in to
   │             GitHub from the terminal — the only admin/password chapter
   ├─ Stage 5  Set up Python & your AI tools — uv, AI CLIs, VS Code extensions, create the
   │             course project, sign in to Copilot / Codex / Gemini (no admin)
   └─ Stage 6  Check everything works  →  🎉 success screen
/setup/[os]/extras    Optional add-ons (not required to start class; here when you need them):
                        Claude Code · the course database (Supabase/Postgres) ·
                        deploy your app (Streamlit Community Cloud / Hugging Face Spaces) · Node.js
/help                 IT Help Hub — filterable FAQ / troubleshooting (extensible)
/help/[topic]         Individual troubleshooting article
/glossary             Plain-language definitions (also surfaced inline as tooltips)
```

**Linear by default, jumpable when needed.** A persistent rail shows **"Stage X of 6"** (global distance) plus **"Step X of N"** within a chapter. Returning students see a **"Welcome back — resume at Stage 5?"** banner. "Next step ▸" is the single primary action on every screen.

---

## 6. The landing page

- Warm one-line promise: *"Let's get your laptop ready for DSO-576 — one small step at a time. No experience needed."*
- **Reassurance band:** "≈30–40 minutes · all free · you only need to copy and paste."
- **Resume banner** (only if `localStorage` has progress): *"Welcome back — pick up at Stage 5?"*
- **Big OS picker** — three large buttons (macOS / Windows / Linux) with logos. The page **auto-detects** the visitor's OS (`navigator.userAgent`) and pre-highlights the likely one with *"Looks like you're on a Mac — is that right?"* (keyboard-dismissible; never auto-advances).
- A small *"How do I know which I have?"* expander (Apple menu → About This Mac, etc.).
- Exactly two secondary links (kept minimal): **"I just need IT help"** → `/help`, and **"What will I end up with?"** → a 4-item illustrated outcome checklist (VS Code, Python via uv, AI assistants, GitHub).

---

## 7. The guided pathway — interaction pattern

**Two ways to use the site, no extra UI.** A first-timer presses **"Start"** and walks Stage 0 → 6 linearly with full hand-holding. An experienced student reads the chapter list and **clicks straight to the chapter they need** (the stepper *is* the jump menu — no separate "advanced mode" screen, no button wall). The terminal/download chapter carries a one-click **"Skip — I know this →"**. The only global control is a single **"Show detailed help"** switch.

**Progressive disclosure is the core rule: show one step at a time; reveal detail on demand.**

- The pathway renders as a **vertical stepper of chapters**. Only the **current chapter** is expanded; completed chapters collapse to a green check + title; future chapters are dimmed (AA-legible).
- Within a chapter, content is a sequence of **step cards**, ideally **one command each**. Each card has a checkbox; checking it auto-scrolls to the next and updates progress. Progress persists **per-OS** in `localStorage`.
- **One global "Beginner mode" toggle (default ON)** instead of per-card depth toggles. ON = explanations, GIFs, and "why this matters" expanded inline. OFF ("Fast path") = just goal + command + "what you should see." One decision, applied site-wide — serves both nervous beginners and confident users without a control on every card.
- **OS-conditional rendering:** content is filtered to the chosen OS; a Mac student never sees a Windows command. A header **"Change OS"** link keeps each OS's progress separate and **confirms first** (*"Switch to Windows? Your Mac progress is saved."*). Back/forward never resets checkboxes.
- **"😟 Stuck? Get help" is a sticky overlay/drawer on every screen — it never navigates away.** It shows the step's common fixes, the canonical *"paste your exact command and the full error into an AI assistant"* workflow, and links to `/help` articles that **open in a new tab/modal**. In early chapters (before any AI tool is installed) the panel routes to **human help (Marshall HelpDesk) and ChatGPT-in-a-browser**, not tools that don't exist yet.

### Anatomy of a command card
```
┌─────────────────────────────────────────────┐
│ ✅  Stage 4 · Step 3 of 5   ·  macOS          │  ← global + local position
│ Install the tools you'll use every day        │  ← plain goal
│                                               │
│ ┌───────────────────────────────[ Copy ]──┐  │
│ │ brew install git gh                      │  │  ← one-click copy (aria-live)
│ └──────────────────────────────────────────┘  │
│                                               │
│ ▸ What you should see        (collapsed)      │
│ ▸ Why / explain this    (open if Beginner ON) │
│ ▸ It didn't work?            (collapsed)      │  ← per-card fix + AI/human help
│                                               │
│ [ ☐ I did this ]                  Next ▸      │
└─────────────────────────────────────────────┘
```

---

## 8. Chapter-by-chapter content outline

Content is lifted/condensed from `student-setup-guide.md` and reordered so the GitHub Education application **starts early and runs in the background** while the slow software installs.

**Stage 0 — Orientation.** What we'll accomplish, the four end results, time estimate, and "you literally only copy and paste; if anything breaks, every step has a help button." Calm tone.

**Stage 1 — Meet your computer.** *Beginner foundations, taught before any command. Fully **skippable**: a "Already comfortable with the terminal and downloading files? **Skip to Stage 2 →**" link sits at the top, so an experienced student bypasses the whole chapter in one click.* Each item is its own small card:
- **What the terminal is** + how to open it: Mac (Cmd+Space → "Terminal"), Windows (Start → "PowerShell"), Linux (Ctrl+Alt+T) — short GIF **+ static screenshot fallback**.
- **Download a file and find it again** — *always shown, not deferred* (directly addresses the stated beginner gap): what the Downloads folder is, how to locate an installer, double-click to run, per-OS screenshot.
- **How to run a command** (click, paste, Enter) and **how to copy from this site** (Copy button; Cmd/Ctrl+V; right-click paste in PowerShell).
- **Two ideas taught once here and tooltip-linked everywhere they recur:** (a) *the invisible password* — "when it asks for your password, nothing appears as you type. That's normal — type it and press Enter," with a GIF of a cursor that doesn't move; (b) *"close and reopen the terminal"* — what it means (quit fully, not just the tab), why (it refreshes where the computer looks for new tools), and how (reopen via the method above).
- Curated **YouTube links** ("Terminal for absolute beginners," one per OS) behind a "Want to watch first?" expander. *(Specific videos vetted at build time; placeholders in `/content`.)*

**Stage 2 — Create your GitHub account.** *(Current flow, researched.)*
- Go to **github.com/signup**.
- Enter **email** — **use your USC email** (`@usc.edu`); this is what makes GitHub Education fast next.
- Create a password; **choose a professional username** (real name or initials — future employers see it).
- **Verify your email:** GitHub emails a code; enter it. (You can't create repos until email is verified.)
- You can click **"Skip personalization."**
- Callout: *"Keep your username and password somewhere safe — you'll sign in again from the terminal in Stage 4."*

**Stage 3 — Start GitHub Education (Student Developer Pack).** *(Current flow, researched. Framed as non-blocking.)*
- Why: *"This is what makes **GitHub Copilot free** for you."*
- Go to **github.com/settings/education/benefits** → **"Start an application."**
- Fastest path: verify with your **school-issued `@usc.edu` email** — if GitHub recognizes the domain, approval can take **minutes**.
- If email verification fails: upload a document showing your name + USC + a date within ~6 months (student ID, class schedule, transcript, or enrollment letter). A human reviews it.
- **Big amber callout:** *"This can take a while to be approved — don't wait. Click Submit, then continue to Stage 4 and keep installing. Come back when you get the approval email."* (This is the whole reason accounts come before installs.)
- Eligibility reminders: enrolled student, ≥13, owns a GitHub account.

**Stage 4 — Install the core software** *(the only admin/password chapter; per-OS; decomposed into one-command cards).*
- **Mac** — separate cards: (1) `xcode-select --install`; (2) **Homebrew install split into three visual sub-steps** — paste the official installer (*"Why is this command so long? Is it safe?"* expander), a screenshot captioned *"it will PAUSE and ask you to press Return — that's expected,"* and a screenshot of the *invisible* password prompt; (3) Apple-Silicon `eval` lines behind an **"Apple Silicon (M1–M4)? run these"** toggle; (4) `brew install --cask visual-studio-code`; (5) `brew install git gh`. Optional local Postgres in a collapsed expander → links to Extras.
- **Windows** — cards: `winget install` VS Code, then Git, then GitHub CLI (one each), with a **"close and reopen PowerShell"** reminder card. Optional Postgres → Extras.
- **Linux** — cards: `sudo apt update` + basics; VS Code (snap or `.deb`, using the Stage 1 download lesson); `gh`; optional Postgres → Extras.
- A plain-language **"What is the admin password?"** card opens the chapter (only this chapter needs it).
- **Sign in to GitHub from the terminal** (folded in here, not its own chapter): `gh auth login` with exact prompt answers (GitHub.com → HTTPS → Yes → login with browser → paste one-time code → Authorize); then `gh auth status`. GIF of the device-code flow **plus** an "It didn't work?" covering the three common dead-ends: browser didn't open, code expired, code mis-copied.

**Stage 5 — Set up Python & your AI tools** *(no admin; one continuous chapter of one-command cards).*
- **uv** installer (per OS) → "close and reopen the terminal" → `uv --version`.
- **AI command-line tools:** Codex CLI, Copilot CLI; **Claude Code shown as clearly optional** ("needs a paid Claude plan — skip if you don't have one" badge, links to Extras).
- **VS Code extensions:** the table (Python, Jupyter, Copilot, Codex, Excel Viewer; Claude Code optional) with the **publisher-verification warning** prominent. Default = click-to-install (beginner-safe); the `code --install-extension` one-liner lives in the Beginner-mode-off / "Fast path" view.
- **Get the course project (clone, don't build):** `git clone https://github.com/pengshi-usc/dso576-unit1-envision-read.git` → `cd dso576-unit1-envision-read` → `uv sync` (this rebuilds the exact package set from the repo's `uv.lock`, so every student gets an identical, working environment and **can't break the shared setup**). The **public Unit 1 repo exists** and starts with a `1-onboarding/` folder; Stage 6's verification scripts (`check_setup.py`, `app.py`) live there. What-each-package-is-for and the uv mental model live in a collapsed "Show detailed help" accordion / `/help`.
- **Sign in to the AI assistants** (keep it to what's important):
  - **GitHub Copilot** — sign in with your GitHub account (free via GitHub Education).
  - **OpenAI Codex** — sign in with your **ChatGPT account at `chatgpt.com` using USC SSO** (your EDU access).
  - **Gemini** *(secondary — short note only)* — also available; log in at `gemini.google.com` with USC SSO. Not required to start class.

**Stage 6 — Check everything works → 🎉 success.** The scripts already ship in the cloned repo (no pasting): run `uv run python 1-onboarding/check_setup.py`, expect all `OK`; then `uv run streamlit run 1-onboarding/app.py` to confirm a browser opens. **Celebration screen:** green checklist of all four outcomes, "You're ready for class," a clear **next action** ("Bookmark this page — it's your IT help all semester" + link to `/help` and `/setup/[os]/extras`).

**Extras (`/setup/[os]/extras`) — optional, mostly "you'll do this in class."**
- **Claude Code** *(researched pricing).* Optional/personal: not required, not provided. Needs your **own paid Claude plan** — **Pro ($20/mo)** includes Claude Code; **Max ($100/$200)** gives much more usage; there is **no free tier**. Install (per-OS one-liners), sign in (`claude`), health check (`claude doctor`), and basic usage (run inside your project folder; ask it to explain an error, plan before editing, review diffs).
- **PostgreSQL database** *(included — covered in full).* Three parts:
  - **(a) Install a local PostgreSQL server** (the optional admin step from Stage 4, for students who need a database on their own machine): `brew install postgresql@16` + `brew services start postgresql@16` (Mac), `winget install PostgreSQL.PostgreSQL.16` (Windows), `sudo apt install postgresql` (Linux).
  - **(b) Connect from Python** — the `psycopg` + SQLAlchemy setup (already installed by `uv sync`), including the **critical `postgresql+psycopg://` gotcha**: a bare `postgresql://` URL makes SQLAlchemy look for psycopg2 and fail confusingly. Ready-made connection-string snippet included.
  - **(c) Hosted option — Supabase** (recommended Postgres backend for the team project): create a project, find the connection string, connect from Python.
  - Postgres also gets its own `/help` articles (install problems; the "psycopg2 not found" error).
- **Deploy your app** — **Streamlit Community Cloud** and **Hugging Face Spaces** (needed for the graded, "live, deployed" team project).
- **Node.js / npm (fnm)** — only for those who add JS/Next.js work (from the guide's instructor section).

---

## 9. IT Help Hub (`/help`) — the comprehensiveness engine

- **Filterable list of troubleshooting articles** (client-side filter, no heavyweight search for v1), authored as structured entries in `/content/help/*` (title, symptom, OS tags, fix steps, related-stage link). The instructor adds an entry by copying one template object — **no React required**.
- **Seeded** from the guide's Troubleshooting + "If you get stuck" sections, plus the review's must-haves:
  - *command not found / not recognized*; *`code` command missing*; *uv package failed*; *wrong Python*; *don't use sudo with brew/uv*.
  - *GitHub Education pending/denied*; *Claude Code health (`claude doctor`)*; *Postgres `psycopg2 not found` SQLAlchemy gotcha*.
  - **NEW must-haves:** *"My laptop is school-managed/locked and admin steps fail"* (loaner / GitHub Codespaces cloud fallback / IT escalation); *"I don't have a laptop"*; *Windows oddness → **WSL2***; *campus/corporate **Wi-Fi, proxy, or firewall** blocking `curl`/installs*; *low disk space*; *antivirus blocking an installer*; *updating tools later*; *uninstalling/resetting a broken install*; *ChatGPT-EDU / Gemini access problems*; *jupytext `# %%` notebooks*; *Snowflake connection*; *Node.js (optional)*.
- **Canonical "Let AI debug it" card** reused everywhere: copy the exact command + full error, say your OS, paste to Codex/Copilot/ChatGPT, fix one thing at a time.
- **Escalation footer on every help page:** Marshall HelpDesk (213-740-3000, HelpDesk@marshall.usc.edu) and instructor office hours (from syllabus).
- Built so the instructor's future *"add instructions for IT issues that come up"* is a one-file edit + redeploy.

---

## 10. Accessibility & beginner-safety checklist

- **Glossary tooltips** on every unavoidable term; full list at `/glossary`. Seed terms: *terminal, CLI / command line, repository, PATH, sudo / admin password, curl, cask, extension, publisher / Marketplace, device code / one-time code, interpreter / `.venv`, package, prompt (returns when done), snap / `.deb`*.
- **Plain-language target: ~Grade-8 reading level**; short sentences, second person, encouraging tone; never assume prior knowledge (the source guide is denser than this and will be rewritten down).
- **WCAG AA** contrast (including dimmed steps); ≥17px body; visible focus rings; full keyboard navigation; auto-detect prompt keyboard-dismissible.
- **Motion:** every GIF has a **static numbered-screenshot fallback**, and GIFs respect `prefers-reduced-motion` (don't rely on a GIF as the only explanation).
- **Screen readers:** copy-success announced via `aria-live`; decorative emoji carry `aria-label`s; images/GIFs have alt text; videos have captions.
- Copy buttons everywhere (no manual selection errors); commands never wrap mid-token.
- "Stuck? Get help" reachable from every screen as a non-navigating overlay; **nothing is a dead end** — every screen, including `/glossary` and the success page, has one clear next action.

---

## 11. Keeping content in sync with the Markdown guide

- **Single source of truth going forward = the site's `/content`** for students; `student-setup-guide.md` remains the printable/instructor copy.
- A short `CONTENT.md` in `apps/course_website/` lists which guide sections map to which chapters and notes that command changes must land in both. *(Optional future enhancement: generate step data from the Markdown so there's a single source — out of scope for v1, but flagged because two hand-synced copies will drift.)*

---

## 12. Syllabus / repo integration (after the site is live)

- Update `syllabus.md` §"Technological Requirements" (line ~62) and the §"Course Materials" Brightspace mention to link to the live URL, then rebuild the `.docx` syllabi via `tools/build_syllabi.py` (per that file's header — do **not** hand-edit the generated docx).
- Add the URL to `RESOURCES.md`.
- Brightspace keeps a link *to* the site (site is canonical for setup).

---

## 13. Build roadmap (after approval)

1. **Scaffold** — `npx create-next-app` in `apps/course_website/`; plain-CSS theme tokens; layout shell (chapter stepper, header with Change-OS + Beginner-mode toggle, global "Stage X of 6", sticky "Stuck?" overlay); per-OS `localStorage` progress hook + resume banner.
2. **Content model & components** — TS types for chapters/steps/help entries; port `student-setup-guide.md` into `/content`; build command-card, copy-button (with `aria-live`), accordion, glossary-tooltip, and GIF-with-screenshot-fallback components.
3. **Pathway pages** — landing + OS picker + auto-detect; render Stages 0–6 + Extras with OS filtering and Beginner-mode.
4. **IT Help Hub** — filterable articles + "Let AI debug" + escalation footer; seed the §9 article set.
5. **Polish & a11y** — videos/GIFs + screenshots, tooltips, axe/Lighthouse AA audit, keyboard + mobile passes, reduced-motion check.
6. **Deploy** — Vercel via MCP, public URL; smoke-test on a real Mac and a real Windows machine.
7. **Integrate** — update syllabus + RESOURCES, rebuild docx.

---

## 14. Verification (how we'll know it works)

- **Content accuracy:** every command on the site matches `student-setup-guide.md` and runs clean on a fresh Mac and a fresh Windows machine — ideally a real zero-experience tester does a full dry run end-to-end.
- **Functional:** OS auto-detect + manual pick; OS filtering hides wrong-OS commands; copy buttons copy exact text; progress persists across reload and is per-OS; Change-OS confirms and preserves; "Stuck?" overlay never loses place; every help link resolves.
- **Accessibility:** axe/Lighthouse AA pass; keyboard-only walkthrough; screen-reader copy-button + emoji check; reduced-motion check; mobile layout (single bottom CTA).
- **Deploy:** public URL loads with no login from a fresh incognito browser.

---

## 15. Change log

### v2.1 — instructor refinements
- **Wide audience, few buttons:** the chapter stepper doubles as a jump menu (experienced students click ahead); the terminal/download chapter is one-click skippable; one "Show detailed help" switch covers the beginner/expert split.
- **USC colors:** official Cardinal + Gold light theme, its own identity (not matched to the quiz app).
- **Course project:** clone a **public course repo + `uv sync`** (was `uv init`), so students can't break the shared setup.
- **ChatGPT-EDU / Gemini:** USC-SSO logins at `chatgpt.com` / `gemini.google.com`; Gemini demoted to a brief note.
- **PostgreSQL:** elevated to a full three-part section (local server + Python connection + Supabase) plus help articles.
- **Analytics enabled; default Vercel domain.** Open questions resolved → see Decisions.

### v2 — from the four-agent review

- **Efficiency:** 11 stages → **7 chapters** (merged terminal-skills, merged install+gh-auth, merged uv+CLIs+extensions+project+sign-ins); accounts made **non-blocking** (start Education, keep installing); **one global Beginner-mode toggle** replaces per-card depth toggles; Apple-Silicon auto-branch toggle.
- **Accessibility:** Homebrew install **split into three visual sub-steps**; *invisible password* and *reopen terminal* taught once and tooltip-linked; **download-and-find-a-file promoted to an always-shown Stage 1 step**; expanded tooltip list; **static-screenshot fallbacks** for all GIFs; `aria-live`/`aria-label` specifics; early "Stuck?" routes to human help, not not-yet-installed tools; Grade-8 reading target.
- **Comprehensiveness:** added **Gemini**, **ChatGPT-EDU access**, **Supabase/database**, **deployment (Streamlit Cloud / HF Spaces)**, **laptop-less / locked-laptop** path, WSL2, Wi-Fi/proxy, disk, antivirus, updating/uninstalling, jupytext, Snowflake; surfaced the **syllabus "clone + `uv sync`" vs. guide "`uv init`" conflict** as a gate question.
- **Navigation:** silent **resume banner**; **"Stuck?" is a non-navigating overlay**; **non-destructive Change-OS** with confirm + per-OS progress; dense stages **split into one-command cards**; global **"Stage X of 6"**; single mobile primary CTA; `/help` filter instead of global search; no dead ends.

---

## Decisions (confirmed by instructor)

1. **Audience:** serve the full range with minimal UI — experienced students jump to any chapter via the stepper and can skip the terminal/download chapter in one click; beginners get full hand-holding via the single "Show detailed help" switch. Keep buttons few.
2. **Color scheme:** **official USC colors** (Cardinal `#990000` + Gold `#FFCC00`), light theme — its own identity, not matched to the practice-quiz app.
3. **Course project:** students **`git clone` a public course repo + `uv sync`** (they can't break the shared setup). **Created & live:** https://github.com/pengshi-usc/dso576-unit1-envision-read (Unit 1, public, starts with `1-onboarding/`; verified clone → `uv sync` → checks pass). One repo per unit going forward.
4. **ChatGPT-EDU / Gemini:** students log in at `chatgpt.com` / `gemini.google.com` via **USC SSO**. Codex (ChatGPT) is important; **Gemini is secondary** — a brief note, not a required step.
5. **PostgreSQL:** **included in full** — local server install (optional admin step) + Python connection (`psycopg`/SQLAlchemy gotcha) + hosted Supabase option, with its own help articles.
6. **Domain:** default `*.vercel.app` URL — no custom domain.
7. **Analytics:** **enabled** (Vercel Web Analytics — low-effort).

**No remaining blockers** — the Unit 1 course repo is created and the clone path is verified. Awaiting your gate approval to build the website itself.
