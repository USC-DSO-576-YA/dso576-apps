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
  /** Optional command(s) that help. Rendered as copyable blocks, same as the
   *  setup pathway — a FAQ answer whose commands are trapped in prose makes
   *  the reader retype them, which is how typos enter. */
  commands?: string[];
  /** Prose that belongs AFTER the commands (caveats, what to do if it still
   *  fails). Without this, a follow-up sentence has to sit above the commands
   *  it refers to, or be crammed into `fix`. */
  fixAfter?: string;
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
      "A USC Qualtrics form (~4 minutes), linked from the setup guide's \"Introduce yourself\" chapter near the end. It asks your preferred name, background, what you want from the course, your Python and AI-agent experience, and your GitHub username; your instructor reads the answers and forms project teams from them. Spell the GitHub username exactly as you created it (gh auth status prints it) — it's how you're invited to the course repos before they turn private after week 2 — and submit early so your access is ready.",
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
    fix: "The usual cause is LOCATION, not your documents. GitHub verifies you are physically near the campus you claim, using your BROWSER'S location pop-up. So: apply while you are on campus, allow the location pop-up when the browser asks (re-enable it for github.com in browser settings if you blocked it before), and turn any VPN OFF — GitHub's own instructions say you may not use a VPN when applying, and one will get you rejected. That is the reverse of most USC systems, where the VPN is what gets you in. GitHub also says that \"if the application asks for an academic email, you must add and verify one on your GitHub account before applying\" \u2014 so add your @usc.edu under Settings → Emails and click the confirmation link first. If a document is asked for, GitHub accepts a school ID showing a CURRENT ENROLLMENT DATE, a class schedule, a transcript, or an enrollment letter — a schedule or letter is usually easiest, since most ID cards carry no enrollment date. You can reapply after fixing what was wrong. None of this blocks the course — if you are off campus, just do this step before or after class; Codex through your USC ChatGPT Edu account is the agent we actually use."
  },
  {
    id: "credits-wrong-account",
    title: "I claimed the $100 Codex credits on the wrong account",
    symptom:
      "Ran the student verification while signed in to the USC Edu account (or any account that isn't the personal one), and the credits are not usable.",
    fix:
      "Be aware this may not be recoverable. The credits are granted only on \"a ChatGPT Free, Go, Plus, or Pro plan\", which a USC ChatGPT Edu account is not — so they could never have landed there. The check is also one-shot: it runs through SheerID against you personally rather than your email, and OpenAI's terms say they \"aren't able to reset the SheerID verification process or transfer your eligibility to a different account\" — so a second attempt from another account usually returns \"Verification Limit Exceeded\". Worth trying anyway: contact OpenAI support, explain that the verification landed on a managed school workspace that cannot hold the credits, and ask them to reset it. Some students have had this granted. If it cannot be reset, nothing about the COURSE is broken — your USC ChatGPT Edu account is the Codex access we actually use in class, and the $100 was only the backup for when its limits run out. If you exhaust the Edu limits later, the fallback is a $20/month ChatGPT plan, which careful usage often makes unnecessary.",
  },
  {
    id: "codex-limits",
    title: "Codex says I've hit my usage limit",
    symptom: "Codex stops working / reports the usage limit is reached.",
    fix: "Sign Codex out and back in with your personal ChatGPT account to use your $100 of student credits (setup's \"Claim your free student AI benefits\" chapter). When those run out too, upgrading that account to the $20/month plan covers the rest of the semester — but careful usage (manage context, don't use heavyweight models for simple tasks) often makes that unnecessary. Edu limits also reset over time, so switching back later works.",
  },
  {
    id: "antivirus-blocks-installer",
    title: "Windows: \u201cThis script contains malicious content\u201d",
    symptom:
      "McAfee or Defender blocks the Codex or uv install line (the error ends ScriptContainedMaliciousContent).",
    os: ["windows"],
    fix:
      "It is a false positive on the SHAPE of the command, not on the file. `irm ... | iex` downloads a script and runs it without saving it \u2014 which is also what real malware does, so antivirus blocks the pattern whatever the source.\n\nRun it in two steps instead. That also lets you see what you are about to run, which is the safer habit anyway: download it, open it in Notepad (it should read like an ordinary installer \u2014 fetch, unzip, add to PATH), then run it.",
    commands: [
      'irm https://chatgpt.com/codex/install.ps1 -OutFile "$env:TEMP\\codex.ps1"',
      'notepad "$env:TEMP\\codex.ps1"',
      'powershell -ExecutionPolicy Bypass -File "$env:TEMP\\codex.ps1"',
      "codex --version",
    ],
    fixAfter:
      "Still blocked? Add a McAfee exclusion for that one file and re-run the third line. Disabling Real-Time Scanning for the two minutes the install takes is a last resort \u2014 turn it straight back on, and never disable it for something you have not read.",
  },
  {
    id: "windows-bash-not-recognized",
    title: "Windows: \u201cbash is not recognized\u201d when running check_setup.sh",
    symptom:
      "`bash check_setup.sh` fails in PowerShell with CommandNotFoundException.",
    os: ["windows"],
    fix:
      "`bash` comes from Git for Windows and is not on PowerShell's PATH by default. Run the check in Git Bash instead: press the Windows key, type \u201cGit Bash\u201d, open it, then `cd ~/dso576/00-setup` and `bash check_setup.sh`. (Everything else in setup is fine to do in PowerShell \u2014 only this script needs Git Bash.) If a terminal inside VS Code or another app cannot find a tool you just installed, close that whole app and reopen it: it is holding the PATH from before the install.",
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
