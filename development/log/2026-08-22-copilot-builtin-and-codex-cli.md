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

## Addendum — checked it online, then softened the copy

Peng asked whether Copilot is really built in on every OS. Verified:

- **VS Code 1.116 (2026-04-15) release notes**: "GitHub Copilot Chat is now
  a built-in extension in VS Code. New users no longer need to install any
  extension to start using Copilot features such as chat, inline
  suggestions, and agents." No platform or OS exception is named — one
  codebase, one bundling decision, shipped on Windows, macOS and Linux
  alike.
- It is the **Microsoft-branded build** that carries it. VSCodium and distro
  `code-oss` do not: the Copilot extensions are restricted to Microsoft's
  marketplace and VSCodium defaults to Open VSX. Not a risk here — the guide
  installs official builds on all three OSes (brew cask, winget
  Microsoft.VisualStudioCode, `snap install --classic code` with the
  Microsoft .deb as the documented fallback).
- **The old listing is not dead yet.** `GitHub.copilot` is still live on the
  Marketplace (v1.388.0, ~74M installs, no deprecation banner), despite the
  2025-11-04 blog saying it "will be deprecated by early 2026" and removed.

So "nothing to install" was true for anyone following this guide (they
install VS Code fresh one chapter earlier) but false in general. Reworded as
a CHECK rather than an assertion: look for the word **Built-in** and a gear
instead of a blue Install button; if a blue Install button IS there, this is
an older VS Code, so install it — and Copilot Chat too. The copy hands the
student the word on their screen rather than a version number they would
have to go and look up. `whatYouSee` no longer counts installs at all, since
the count now depends on their version.

Tests updated to pin both branches and to forbid the old absolute phrasing.
