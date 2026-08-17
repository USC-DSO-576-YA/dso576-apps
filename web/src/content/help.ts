// IT Help Hub entries. To add a new troubleshooting article, copy one object
// and fill it in — no other code changes needed.

import type { OS } from "./site";
import { LOST_CODE_STEPS } from "@/lib/core/identifier";
import { CODE_EMAIL_SUBJECT } from "./site";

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
    id: "how-your-account-works",
    title: "How your account works",
    symptom: "What's my access code, and where do I find it?",
    fix:
      `Your account has two parts, and the same email gave you both. Your HANDLE (like S-K4M7X2) is your name in this app — no real names are stored here, your work saves under it, and your instructor grades by it, so quote it whenever you email about the course. You can always see it: open the \"Logged in\" menu in the top bar, or look at the top of My page. Your ACCESS CODE is your password — 12 characters, from your USC email (subject "${CODE_EMAIL_SUBJECT}"). You sign in with the CODE only; the handle is not typed anywhere. Treat the code like any password: keep it to yourself, and don't share it. The app never shows your code on screen, so if you lose it, search that email — or ask your instructor to send it again.`,
  },
  {
    id: "pre-course-survey",
    title: "The Pre-Course Survey",
    symptom: "What's the survey the setup guide mentions?",
    fix:
      "A USC Qualtrics form (~4 minutes), linked from the setup guide's chapter \"Read what the course is about — and introduce yourself\", near the end. Worth opening even if you think you know what it is: it starts with the clearest statement of what this course teaches — why directing an AI coding agent is becoming a baseline analyst skill, why you still learn Python when the agent writes the code, the Envision → Decompose → Validate → Refine loop you'll practise all semester, why the weekly quizzes are closed-book, and that no prior programming experience is assumed. The syllabus is linked there too. Then it asks your preferred name, background, what you want from the course, your experience level, and your GitHub username. Your instructor reads the answers to form project teams. Give the GitHub username you created during setup, spelled exactly (gh auth status prints it) — that one is how you're invited to the course GitHub organization so you can still open the repos after week 2, when they turn private — and submit early so your access is ready before the flip.",
  },
  {
    id: "lost-access-code",
    title: "I lost my access code",
    symptom: "Can't find your code to sign in.",
    fix:
      "Try these in order: " +
      LOST_CODE_STEPS.map((s, i) => `${i + 1}) ${s}`).join(" "),
  },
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
    fix: "Sign Codex out and back in with your personal ChatGPT account to use your $100 of student credits (setup's \"Claim your free student AI benefits\" chapter). When those run out too, upgrading that account to the $20/month plan covers the rest of the semester — but careful usage (manage context, don't use heavyweight models for simple tasks) often makes that unnecessary. Edu limits also reset over time, so switching back later works.",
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
    id: "no-org-invite",
    title: "I never got my invitation to the course GitHub organization",
    symptom: "No email about the course GitHub org (private-repo weeks).",
    fix: "First submit the Pre-Course Survey (that's how the invite is sent — it carries your GitHub username) if you haven't. Then check your USC email inbox and spam, and look at github.com/notifications while signed in to GitHub — pending invitations show up there even if the email got lost. Still nothing? Email your instructor your exact GitHub username.",
  },
  {
    id: "access-code-rejected",
    title: "My access code doesn't work",
    symptom: "Signing in with your code fails.",
    fix: `Codes aren't case-sensitive, so capitalization isn't the problem — but codes never contain 0, O, 1, I, L or U, so re-check for a misread. Your code is 12 characters and comes from your USC email (subject "${CODE_EMAIL_SUBJECT}") — make sure you're entering that, not something shorter. Still stuck? See "I lost my access code" above.`,
  },
  {
    id: "repo-link-404",
    title: "My course repo link shows a 404 page",
    symptom: "GitHub says the repository doesn't exist.",
    fix: "After week 2 the course repos are private, and GitHub shows 404 until you accept your invitation to the course organization. Check your USC email and github.com/notifications and accept it, make sure you're signed in to the right GitHub account, then open the link again. Still stuck? Email your instructor.",
  },
  {
    id: "let-ai-debug",
    title: "Let an AI assistant debug an error for you",
    symptom: "A command failed and you don't know why.",
    fix: "Copy the exact command you ran AND the full error message (all of it). Paste both into Codex, Copilot, or ChatGPT in your browser, and say which operating system you're on. Fix one problem at a time, and re-run the command after each change. (You run the commands — the AI can't do the browser sign-ins for you.)",
  },
];
