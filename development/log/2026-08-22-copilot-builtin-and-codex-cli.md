# 2026-08-22 — Copilot is built in; the Codex CLI is not the extension

Two student emails on the same morning, both about the setup guide telling
them to do something the software no longer asks for.

## 1. "GitHub Copilot" cannot be installed — because it is already installed

A student searched the VS Code Marketplace for **GitHub Copilot** and found
only **GitHub Copilot Chat**, marked *Built-in*, with a gear icon where the
blue Install button should be. He read that as a failure and wrote in.

It is not a failure: current VS Code ships Copilot. There is no separate
installable listing any more, so the extensions step was sending every
student to hunt for a button that does not exist.

Changed in `web/src/content/stages.ts`, step `extensions`:

- Copilot moved to the END of the list and relabelled: "nothing to install"
  + the exact string the student sees (`GitHub Copilot Chat`, "Built-in").
  It lives in `list`, which renders in BOTH walk and condensed modes —
  `body` is dropped in condensed, so the fact would have gone missing there.
- `why` now says four to install, not five.
- `whatYouSee` counts four gears, and says Copilot shows one for free.
- New `didntWork`: the "only Chat comes up, with no Install button" case,
  answered in the student's own words.

Test: a new case in `stages.test.ts` pins the Copilot list entry (built-in,
names the Chat listing, "nothing to install"), the `didntWork` text, and
that `whatYouSee` no longer claims five. Runs for all three OSes.

## 2. The Codex EXTENSION is not the Codex CLI (repo `00-setup`)

Students install the OpenAI Codex extension in VS Code, see the Codex icon
appear, and reasonably believe the AI-tools step is done. Then
`check_setup.sh` prints `FAIL Codex` with the hint "redo the 'Set up your AI
tools' step (install Codex)" — i.e. it told them to do the very thing they
had just done, and said nothing about the distinction.

Changed in `pengshi-usc/00-setup`, `check_setup.sh`:

- Label is now `Codex CLI (not extension)`, hint names the extension
  explicitly.
- A footer block prints ONLY when that check failed: extension vs
  command-line tool spelled out, the install line for each OS, and the
  reopen-your-window reminder (the usual second failure).

Verified both branches: run with a stripped PATH (footer prints), and a
normal run on a machine that has the CLI (16/16, no footer).

## Verification

`npm test` (1067 passed) and `npm run build` green; the mac page eyeballed
at `/setup/mac` in "Show all commands" mode — the new list entry, the
counts, and the "Didn't work?" fold all render, with the bold markup
rendering as markup rather than literal asterisks.
