// IT Help Hub entries. To add a new troubleshooting article, copy one object
// and fill it in — no other code changes needed.

import type { OS } from "./site";

export interface HelpEntry {
  id: string;
  title: string;
  /** Short symptom line, shown under the title and used for filtering. */
  symptom: string;
  /** Which operating systems this applies to (empty = all). */
  os?: OS[];
  /** The fix, as plain-language steps. */
  fix: string;
  /** Optional command(s) that help. */
  commands?: string[];
}

export const HELP_ENTRIES: HelpEntry[] = [
  {
    id: "command-not-found",
    title: '"command not found" or "not recognized" right after installing',
    symptom: "A tool you just installed isn't recognized.",
    fix: "Close the terminal window completely and open a brand-new one. Installers only update things for windows opened afterward.",
  },
  {
    id: "code-command",
    title: 'The "code" command doesn\'t work in the terminal',
    symptom: "Typing code . does nothing.",
    os: ["mac"],
    fix: "Open VS Code → press Cmd + Shift + P → type \"Shell Command: Install 'code' command in PATH\" → press Enter. Then it works in new terminals.",
  },
  {
    id: "uv-add-failed",
    title: "A Python package failed to install",
    symptom: "uv sync or uv add showed an error.",
    fix: "It's safe to run again. Make sure you're inside the course folder, then re-run uv sync. Most failures are a dropped download and fix themselves on a second try.",
    commands: ["uv sync"],
  },
  {
    id: "wrong-python",
    title: "The wrong Python is being used",
    symptom: "Imports fail even though packages are installed.",
    fix: "Always run Python through uv from inside the project folder: uv run python yourfile.py. This guarantees it uses the project's environment.",
    commands: ["uv run python yourfile.py"],
  },
  {
    id: "no-sudo",
    title: "Don't use sudo with brew, uv, or the AI installers",
    symptom: "Permission errors on Mac/Linux.",
    os: ["mac", "linux"],
    fix: "Never put sudo in front of brew, uv, or the AI tool installers. If you did so by accident and now see permission errors, ask the instructor before continuing.",
  },
  {
    id: "gh-linux-source",
    title: "Install gh on Linux from GitHub's official source",
    symptom: "apt gives an old gh, or it fails.",
    os: ["linux"],
    fix: "Use GitHub's official package source, then install:",
    commands: [
      "sudo mkdir -p -m 755 /etc/apt/keyrings",
      "wget -qO- https://cli.github.com/packages/githubcli-archive-keyring.gpg | sudo tee /etc/apt/keyrings/githubcli-archive-keyring.gpg > /dev/null",
      'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" | sudo tee /etc/apt/sources.list.d/github-cli.list > /dev/null',
      "sudo apt update && sudo apt install -y gh",
    ],
  },
  {
    id: "education-pending",
    title: "GitHub Education is still pending or was denied",
    symptom: "Copilot isn't free yet / application not approved.",
    fix: "Approval can take time — keep going with the rest of setup. If it was denied, re-apply with a clear document (student ID, class schedule, or enrollment letter showing your name, USC, and a recent date). You can still use Codex meanwhile.",
  },
  {
    id: "codex-limits",
    title: "Codex says I've hit my usage limit",
    symptom: "Codex stops working / reports the usage limit is reached.",
    fix: "Sign Codex out and back in with your personal ChatGPT account to use your $100 of student credits (Setup Stage 3). When those run out too, upgrading that account to the $20/month plan covers the rest of the semester — but careful usage (manage context, don't use heavyweight models for simple tasks) often makes that unnecessary. Edu limits also reset over time, so switching back later works.",
  },
  {
    id: "windows-cli-odd",
    title: "Windows: an AI command-line tool behaves oddly",
    symptom: "A CLI works strangely on native Windows.",
    os: ["windows"],
    fix: "Native Windows is supported, but if you hit problems you can install and run the tool inside WSL2 (Windows Subsystem for Linux) and follow the Linux steps there. Ask the instructor if you're unsure.",
  },
  {
    id: "locked-laptop",
    title: "My laptop is school-managed/locked and the install steps fail",
    symptom: "Admin/password steps are blocked.",
    fix: "If you can't install software (no admin rights), contact the Marshall HelpDesk to unlock it, borrow a loaner, or ask the instructor about a cloud option (GitHub Codespaces) so you can still do the work in a browser.",
  },
  {
    id: "wifi-proxy",
    title: "Downloads or installs hang on campus/work Wi-Fi",
    symptom: "curl or installers stall or time out.",
    fix: "A campus or corporate network can block installer downloads. Try a different network (home Wi-Fi or a phone hotspot) and run the step again. If it still fails, bring the exact error to office hours.",
  },
  {
    id: "claude-doctor",
    title: "Claude Code health check",
    symptom: "Claude Code (optional) acts up.",
    fix: "Run claude doctor to diagnose problems. Claude Code requires a paid Claude plan — the free plan doesn't include it.",
    commands: ["claude doctor"],
  },
  {
    id: "psycopg2",
    title: 'Database error: "psycopg2 not found" (even though it is installed)',
    symptom: "Connecting to PostgreSQL fails with a psycopg2 error.",
    fix: "The course uses the newer psycopg (version 3). In your connection string, use postgresql+psycopg:// instead of a bare postgresql://. The bare form makes the tool look for the old psycopg2 driver and fail.",
    commands: ['create_engine("postgresql+psycopg://user:password@host:5432/dbname")'],
  },
  {
    id: "no-repo-invite",
    title: "I finished signup but never got my GitHub repo invitation",
    symptom: "No email about your course repo.",
    fix: "First check your USC email inbox (and spam) — the invite goes to the address GitHub has for you. Also look at github.com/notifications while signed in to GitHub: pending invitations show up there even if the email got lost. Still nothing? Go back to the Setup page and press the try-again button on the repo step — it's safe to press more than once.",
  },
  {
    id: "access-code-rejected",
    title: "My access code doesn't work",
    symptom: "Signing in with your code fails.",
    fix: "Codes are not case-sensitive, so capitalization isn't the problem — but re-check easily confused characters (0 vs O, 1 vs l). If you're still signed in on another device (your laptop, another browser), sign in there and click your code in the top bar to reveal it again. Otherwise use \"Lost your code?\" on the sign-in card: enter your USC email and GitHub username and you're back in. If none of that works, email your instructor.",
  },
  {
    id: "github-username-typo",
    title: "I typed my GitHub username wrong at signup",
    symptom: "Repo invites go to the wrong GitHub account.",
    fix: "You can't fix this yourself — only your instructor can change the GitHub username on file. Email them your correct username (copy it exactly from your GitHub profile page) and they'll update it and re-send the repo invitation.",
  },
  {
    id: "email-already-registered",
    title: '"This email already has an account" when signing up',
    symptom: "Signup says your USC email is taken.",
    fix: "You already have an account — you signed up earlier and just need to sign back in, not create a new account. If you don't have your access code anymore, use \"Lost your code?\" on the sign-in card with your USC email and GitHub username.",
  },
  {
    id: "repo-link-404",
    title: "My course repo link shows a 404 page",
    symptom: "GitHub says the repository doesn't exist.",
    fix: "The repo exists — GitHub shows 404 until you accept your invitations. There are TWO: one to join the course organization and one for your personal repo. Check your USC email and github.com/notifications and accept both. Make sure you're signed in to the GitHub account whose username you gave at signup, then open the link again.",
  },
  {
    id: "let-ai-debug",
    title: "Let an AI assistant debug an error for you",
    symptom: "A command failed and you don't know why.",
    fix: "Copy the exact command you ran AND the full error message (all of it). Paste both into Codex, Copilot, or ChatGPT in your browser, and say which operating system you're on. Fix one problem at a time, and re-run the command after each change. (You run the commands — the AI can't do the browser sign-ins for you.)",
  },
];
