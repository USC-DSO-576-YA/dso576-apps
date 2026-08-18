# The wrong `bash`: WSL silently answers in PowerShell (2026-08-18)

First student email of the term. A Windows student ran the setup check and got
**14 of 16 FAILs** on a good install — `gh`, `uv`, every Python library, and
Codex all failing, moments after `uv sync` had succeeded in the same window.
He asked whether the cause was his file path: it has spaces, and it is long.

It was neither. `bash check_setup.sh` was typed in **PowerShell**, where `bash`
resolves to `C:\Windows\System32\bash.exe` — the **WSL launcher**, shipped by
Microsoft as part of Windows, not by PowerShell and not by Git. The script ran
inside Ubuntu, a separate world with its own PATH, where none of his
Windows-installed tools exist.

Three signals in the screenshot, all agreeing:

1. `git --version` returned **2.34.1** — Ubuntu 22.04's stock git, not the
   Git for Windows he installed with `winget install Git.Git` (2.4x/2.5x).
2. The VS Code line printed **"Updating VS Code Server to version …"** — the
   remote-side server install, which does not happen on plain Windows.
3. `uv sync` had just succeeded in PowerShell while `uv --version` FAILed
   inside the same bash run: two PATH universes on one machine.

Git Bash was ruled out as the explanation: it inherits the Windows PATH, so
`uv.exe`/`gh.exe`/`codex` would have been found, and its own git IS Git for
Windows.

## Why the guide made this worse

Ch. 7's Windows body asserted that running the check in the wrong terminal
announces itself: "`bash` is not a PowerShell command, so running it there
gives *bash is not recognized*." With WSL installed it announces **nothing**.
The student got no error, 14 FAILs, and a guide telling him the wrong-terminal
mistake was self-evident — so every arrow pointed at his own install. The
promise was true when written and false for any laptop with WSL on it.

## Changes

- **New help entry `windows-wsl-bash`** (Windows-only, "Python and the setup
  check", placed directly after `check-fails`): the diagnosis, BOTH tells so a
  student can self-identify from their own output, and the fix — call Git Bash
  by name, `& "C:\Program Files\Git\bin\bash.exe" check_setup.sh` — plus the
  "Open Git Bash here" route for people who would rather not paste it.
- **Ch. 7 `check` step**: the false promise is gone from `body`; `why` now says
  PowerShell's `bash`, if it has one, is the wrong one; the Windows `helpLink`
  repoints from `check-syntax-error` to the new entry (the higher-frequency
  failure — the new entry links onward to the syntax-error one); `didntWork`
  now separates "a few lines FAIL" (normal, reopen the terminal) from "almost
  every line FAILs" (wrong bash).

## Which terminal, for the rest of the course

The student's immediate follow-up, and worth pinning because it will recur for
every Windows student the new entry sends to Git Bash. Settled position, now in
the entry's closer: **Git Bash only for `.sh` scripts** — rare; `check_setup.sh`
is the only one in the setup repo and Module 1's repo has none — and everything
else (`codex`, `uv`, `git`) in **PowerShell or Command Prompt**, whichever the
student prefers, PowerShell being simply what VS Code opens by default.

Two reasons not to make Git Bash the default, in order of confidence:

- **It diverges from class.** The whole Windows pathway is PowerShell-native
  (`winget`, and both installers are `powershell -ExecutionPolicy ByPass -c
  "irm … | iex"`), and Module 1 §1.3 teaches the VS Code integrated terminal,
  which opens PowerShell. A student who switches stops matching the projector.
- **Codex's TUI is at risk there** — *unverified*. Git Bash runs under mintty,
  a pty emulator rather than a real Windows console, and interactive raw-mode
  TUIs are a known problem class there (dead arrow keys, no render, apparent
  hangs). Module 1 §1.3 has students arrow to "Yes, proceed" — the protected,
  never-cut segment. But the current Codex CLI is Rust (crossterm), not the
  classic Node case, so this needs a 60-second empirical check on a Windows
  box before it is asserted anywhere student-facing. `windows-cli-odd` already
  steers Codex to Windows Terminal/PowerShell independently of this.

Also told the student not to install anything inside WSL — the likeliest
self-inflicted follow-up once someone learns they have a Linux in there.

Note the installers are NOT a reason to prefer PowerShell: `powershell -c "…"`
launches PowerShell as a subprocess, so those lines run fine from Command
Prompt too.

`npm test` 1068 passed, build green, deployed, and both the entry and its
rendering verified on the live `/help`.
