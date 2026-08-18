# Setup guide: full audit and rebuild of the copy (2026-08-17, evening)

Peng's brief: the setup pages are live and ~300 students will follow them.
Go through Mac, Windows and Linux, in BOTH modes, until a fresh pass finds
nothing — clarity, redundancy, ordering, missing information, formatting — and
verify every factual claim against the vendors.

Method: four verification agents against primary vendor docs (reports in
`/tmp/dso576-audit/`, not committed), two independent cold prose reviews, one
cross-check from a second model (Codex CLI), and browser QA of every chapter of
every OS in both modes at 1440px against the deployed build.

## The defects that would have cost the most

**`uv run streamlit hello` does not open a browser on a first run.** It prints
a welcome banner and blocks on an `Email:` prompt. Reproduced under a clean
`HOME` with a real TTY; invisible to scripted testing because Streamlit skips
the prompt when stdin is not a terminal. Every student, on the last command of
the longest step, having just been told a browser would open.

**Windows students' `check_setup.sh` would have died on carriage returns.**
`winget install --id Git.Git -e` takes the installer defaults, which include
`core.autocrlf=true`; `00-setup` had no `.gitattributes`, so the checkout
rewrote the script with CRLF and Git Bash failed before running a single check.
Fixed at the root (`00-setup` commit 6f9781c), with a FAQ entry for anyone
holding a pre-fix clone.

**Condensed mode dropped a hard requirement.** `body` is dropped for any step
with commands, and the chapter-7 step had no `why` — so "this needs Git Bash,
not PowerShell" vanished from the Windows expert view, which then told
experienced students to paste `bash` where it cannot run. Same class of bug:
chapter 2 was `beginnerOnly` at the STAGE level, so condensed mode never
created `~/dso576`, the folder chapter 6 then `cd`s into.

**The step-by-step flow had a dead end.** Gating fell back to a synthetic
`__ack` key written only by a chapter's "Next" button, so a student who took
chapter 4's own advice to skip it and scrolled on met a locked chapter 5 with
no checkbox anywhere to explain what was missing. Chapters with no checkboxes
no longer gate.

**Read-before-you-act ordering.** `link` opens a new tab, and `warning`/`note`
rendered below it — so "the VPN rule is backwards" and "your GitHub username
has to be exact" sat under their own CTAs, while the troubleshooting `helpLink`
sat above them.

**The git-identity step asked for something impossible**: "edit the name and
email, then paste all four lines". The block is not editable and a multi-line
paste runs before you can touch it, so `Your Name` is what got saved. One
command per block now, with the cursor mechanics spelled out (clicking does not
move a terminal cursor).

## Facts that were wrong

- Both VS Code extension display names, each of which ranked a copycat ABOVE
  the real extension in Marketplace search.
- `homebrew-2` was titled as an aside for a minority and was not gated, though
  Homebrew PRINTS those lines rather than running them — skip it on Apple
  Silicon and every later `brew` fails. Also restored the bare `echo >>` guard.
- "A course-only GitHub account is fine" breaks GitHub's ToS (one personal
  account per person) and burns the academic email chapter 4 needs.
- `psql --version` could never work after `brew install postgresql@16`
  (keg-only) or the winget package (no `Commands:` key).
- Copilot: "unlimited" overstated it — GitHub's plans page says Copilot Student
  has unlimited completions but capped chat and agent use.
- The $100 Codex offer is US/Canada by enrolment AND residence.
- The GitHub location/VPN rule is real and widely reported but GitHub publishes
  it nowhere, and the FAQ promised a SheerID reset OpenAI says it cannot do.
- Approval does not activate Copilot; GitHub explicitly says not to buy a plan
  if only paid options appear. That step did not exist and now does.

## Checked and NOT changed, because the claim was wrong

- macOS `code` IS on PATH after `brew install --cask visual-studio-code` — the
  cask carries a `binary` stanza. (Two separate suspicions said otherwise.)
- Homebrew's installer DOES install Apple's Command Line Tools
  (`install.sh:847-876`).
- Telling students to use a personal ChatGPT account does NOT contradict
  OpenAI's terms: "Does my ChatGPT account need to be associated with your
  school? No." Edu is not among the eligible plans.

## Tests added

`stages.test.ts` and a new `Pathway.gating.test.tsx`, covering the bug classes
above so they cannot come back: every `helpLink` id resolves to a real entry
(`types.ts` claimed this was asserted and it was not) and is not scoped to
another OS; the Windows Git Bash requirement survives condensed mode; the
`mkdir` precedes the first `cd` in condensed mode; markup never appears in a
raw-rendered field (this one caught a caption I broke an hour later); and a
chapter with no checkboxes never gates the next one.

## Open items for Peng

1. ~~Confirm Codex Local is enabled for USC's ChatGPT Edu tenant.~~
   **Answered by Peng, 2026-08-18.** USC gives every student a ChatGPT Edu
   account, but Codex and Thinking Mode are off by default and USC ITS enables
   them per request, with department approval
   (https://itservices.usc.edu/ai/chatgpt-edu-at-usc). Peng has filed that
   ServiceNow request on behalf of all incoming MSBA students, justified by
   DSO-576, so they will have it for at least this semester — but ITS may take
   a while to process it and publishes no timeline.
   Shipped as the help entry `codex-edu-not-enabled`, linked from the
   `signin-ai` step: it tells a student this is not their laptop and not
   theirs to fix, to tell the instructor and carry on, and NOT to file their
   own duplicate ticket. The "tell your instructor" instruction is also the
   signal Peng needs for any DSO-576 student who is not an incoming MSBA
   student and so is not covered by the existing request.
2. **OpenAI retires GPT-5.4 / 5.4-mini in Codex for ChatGPT sign-ins on
   2026-08-31**, which is inside the term (replacements: GPT-5.6 Terra / Luna).
3. **Optional:** one throwaway-account test of the $100 claim would settle the
   "multiple workspaces" clause in OpenAI's terms for good. The current copy is
   safe either way — it tells students to verify the balance landed and never to
   re-run the one-shot check from another account.
