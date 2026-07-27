import type { Stage } from "./types";
import {
  OS,
  OS_LABEL,
  BRIGHTSPACE_URL,
  SETUP_TEST_REPO_CLONE,
  SETUP_TEST_FOLDER,
} from "./site";

// Build the full guided pathway for a given operating system.
// All OS-conditional content is resolved here so the UI just renders.
export function getStages(os: OS): Stage[] {
  const term = os === "windows" ? "PowerShell" : "Terminal";
  const osName = OS_LABEL[os];

  // ---- Stage 2: open the terminal (per-OS) ----
  const openTerminal =
    os === "mac"
      ? "Press Cmd + Space, type Terminal, and press Enter. A text window opens — this is where you paste commands."
      : os === "windows"
      ? "Press the Windows key, type PowerShell, and open Windows PowerShell. This is where you paste commands."
      : "Press Ctrl + Alt + T. A text window (the terminal) opens. This is where you paste commands.";

  const pasteHow =
    os === "windows"
      ? "Click the Copy button on this site, then click in the PowerShell window and right-click (or press Ctrl + V) to paste. Press Enter to run."
      : "Click the Copy button on this site, then click in the Terminal window and press Cmd/Ctrl + V to paste. Press Enter to run.";

  // What `pwd` should print once you're inside the course folder (per-OS path
  // shape). Used for the "check you're in the right place" steps.
  const pwdInDso576 =
    os === "mac"
      ? 'a path that ENDS in "/dso576" — like /Users/you/dso576.'
      : os === "windows"
      ? 'a path that ENDS in "\\dso576" — like C:\\Users\\you\\dso576.'
      : 'a path that ENDS in "/dso576" — like /home/you/dso576.';

  // ---- Stage 5: install core software (per-OS) ----
  const installCoreSteps =
    os === "mac"
      ? [
          {
            id: "admin-pw",
            title: "About the password it will ask for",
            beginnerOnly: true,
            body:
              "This is the only chapter that may ask for your computer's admin password. That's expected — it's how a Mac lets you install software.",
            note:
              "When you type your password, nothing shows up on screen — no dots, no stars. That is normal. Type it and press Enter.",
          },
          {
            id: "xcode",
            title: "Install Apple's command-line tools",
            body: "Paste this and press Enter. If a popup appears, click Install and wait for it to finish.",
            commands: [{ code: "xcode-select --install" }],
            whatYouSee:
              "Either a popup asking to install (click Install), or a message that the tools are already installed. Both are fine.",
          },
          {
            id: "homebrew-1",
            title: "Install Homebrew — paste the official installer",
            body:
              "Homebrew installs software on a Mac. Paste this whole line — it's the official, safe installer.",
            commands: [
              {
                code: '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"',
              },
            ],
            note:
              "It will pause and say \"Press RETURN to continue\" — press Return. Then it asks your password (nothing shows as you type). Takes a few minutes.",
          },
          {
            id: "homebrew-2",
            title: "Turn on Homebrew (Apple Silicon Macs: M1–M4)",
            body:
              "On Apple Silicon Macs (M1–M4), run these two lines so brew works in new windows. Intel Macs can skip this.",
            commands: [
              {
                code: 'echo \'eval "$(/opt/homebrew/bin/brew shellenv)"\' >> ~/.zprofile\neval "$(/opt/homebrew/bin/brew shellenv)"',
              },
            ],
            explain: "Not sure? Apple menu → About This Mac. \"Apple M…\" = run it. \"Intel\" = skip.",
            didntWork:
              "Run brew --version. A version number means you're set. \"command not found\" → close and reopen the Terminal and try again.",
          },
          {
            id: "vscode",
            title: "Install VS Code (your editor)",
            commands: [{ code: "brew install --cask visual-studio-code" }],
            note: "If brew says \"command not found\", do the Apple Silicon step above first.",
          },
          {
            id: "git-gh",
            title: "Install git and the GitHub tool",
            commands: [{ code: "brew install git gh" }],
            whatYouSee: "Lots of progress text, ending without an error. That's success.",
          },
        ]
      : os === "windows"
      ? [
          {
            id: "admin-pw",
            title: "Heads up: Windows may ask permission to install",
            beginnerOnly: true,
            body:
              "This is the only chapter where Windows may pop up a \"Do you want to allow this app to make changes?\" box. Click Yes — that's expected.",
          },
          {
            id: "vscode",
            title: "Install VS Code (your editor)",
            body: "Windows has a built-in installer called winget. Paste this and press Enter.",
            commands: [{ code: "winget install --id Microsoft.VisualStudioCode -e" }],
          },
          {
            id: "git",
            title: "Install Git",
            commands: [{ code: "winget install --id Git.Git -e" }],
            note: "Git is required — don't skip it.",
          },
          {
            id: "gh",
            title: "Install the GitHub tool",
            commands: [{ code: "winget install --id GitHub.cli -e" }],
          },
          {
            id: "reopen",
            title: "Close and reopen PowerShell",
            body:
              "Fully close the PowerShell window and open a new one. This lets Windows find the tools you just installed.",
            explain:
              "Newly installed tools are only recognized in windows opened *after* the install. Closing and reopening refreshes that — it does not undo anything.",
          },
        ]
      : [
          {
            id: "admin-pw",
            title: "About sudo (the admin password)",
            beginnerOnly: true,
            body:
              "Commands that start with sudo install system software and will ask for your password. That's expected in this chapter only.",
            note: "When you type your password, nothing appears on screen. That is normal — type it and press Enter.",
          },
          {
            id: "apt",
            title: "Update and install the basics",
            commands: [{ code: "sudo apt update\nsudo apt install -y curl git build-essential" }],
          },
          {
            id: "vscode",
            title: "Install VS Code (your editor)",
            body: "Easiest option, works on most systems:",
            commands: [{ code: "sudo snap install --classic code" }],
            didntWork:
              "No snap? Download the .deb from code.visualstudio.com/Download, then in your Downloads folder run:  sudo apt install ./code_*.deb",
          },
          {
            id: "gh",
            title: "Install the GitHub tool",
            commands: [{ code: "sudo apt install -y gh" }],
            didntWork:
              "If that gives an old version or fails, use GitHub's official source (see the Help page article \"Install gh on Linux\").",
          },
        ];

  // ---- Stage 6: per-OS installers for uv and the AI tools ----
  const uvInstall =
    os === "windows"
      ? 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"'
      : "curl -LsSf https://astral.sh/uv/install.sh | sh";

  const aiTools =
    os === "windows"
      ? [
          {
            code:
              'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"',
            caption: "OpenAI Codex (you have this via your USC ChatGPT Edu account)",
          },
        ]
      : [
          {
            code: "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
            caption: "OpenAI Codex (you have this via your USC ChatGPT Edu account)",
          },
        ];

  const stages: Stage[] = [
    // ===================== STAGE 1: Start here =====================
    {
      id: "orientation",
      num: 1,
      title: "Start here",
      intro: "How this works.",
      beginnerOnly: true,
      steps: [
        {
          id: "welcome",
          title: `Let's set up your laptop for ${osName}`,
          body:
            "Go top to bottom. You copy and paste each command — you don't need to understand them. Check off each step as you finish; the next one opens when you do.",
        },
        {
          id: "safety",
          title: "If a step doesn't work",
          body:
            "Every command has a \"Didn't work?\" helper, and the Help page covers common snags. Experienced? Use \"Show all commands\" up top to skip the hand-holding.",
        },
      ],
    },

    // ===================== STAGE 2: Meet your computer =====================
    {
      id: "terminal",
      num: 2,
      title: "Meet your computer",
      intro: "The terminal, files, and your course folder — for first-timers.",
      skippable: true,
      beginnerOnly: true,
      steps: [
        {
          id: "what-terminal",
          title: "What the terminal is",
          body:
            "The terminal is a window where you type commands instead of clicking. It looks plain, but it's just a place to paste the lines this guide gives you.",
        },
        {
          id: "open-terminal",
          title: `Open the ${term}`,
          body: openTerminal,
        },
        {
          id: "run-command",
          title: "How to run a command",
          body: pasteHow,
        },
        {
          id: "done-command",
          title: "How to tell a command finished",
          body:
            "When a command is done, the prompt (the short text with a blinking cursor) comes back and waits for you. If it's still printing text, just wait.",
        },
        {
          id: "invisible-pw",
          title: "Two things that are always normal",
          body:
            "1) Typing a password shows nothing on screen — just type it and press Enter.  2) \"Close and reopen the terminal\" only refreshes it; it never undoes your work.",
        },
        {
          id: "make-folder",
          title: "Make your course folder (do this now)",
          body:
            "Everything you clone this term lives in one folder called dso576. Make it and step into it — copy each line, top to bottom:",
          commands: [
            { code: "mkdir ~/dso576", caption: "Create the folder:" },
            { code: "cd ~/dso576", caption: "Step into it:" },
            { code: "pwd", caption: "Check where you are:" },
          ],
          whatYouSee: `The last command (pwd) prints ${pwdInDso576} If it does, you're standing inside your course folder — that's exactly where every clone below happens.`,
          didntWork:
            "\"File exists\" on mkdir just means the folder was already there — that's fine, run cd ~/dso576 anyway. If pwd doesn't end in dso576, run cd ~/dso576 again.",
          explain:
            "~ is your home folder, so ~/dso576 is the same place every time no matter which window you open. From here on, always cd ~/dso576 before you clone something.",
        },
      ],
    },

    // ===================== STAGE 3: GitHub account =====================
    {
      id: "github-account",
      num: 3,
      title: "Create your GitHub account",
      intro: "Working with git/GitHub is part of the course. The account is free — a course-only account is fine.",
      steps: [
        {
          id: "signup",
          title: "Go to the GitHub sign-up page",
          body: "Open this page and start the sign-up:",
          link: { href: "https://github.com/signup", text: "Open github.com/signup" },
        },
        {
          id: "email",
          title: "Use your USC email",
          body:
            "Enter your USC email (the @usc.edu one). Using your school email is what makes the next step — free Copilot — fast.",
        },
        {
          id: "username",
          title: "Pick a professional username",
          body:
            "Choose a password, then a username you wouldn't mind a future employer seeing — your real name or initials work well.",
          note: "Write your username and password somewhere safe. You'll sign in again later, from the terminal, when you install the core software.",
        },
        {
          id: "verify",
          title: "Verify your email",
          body:
            "GitHub emails you a code. Enter it to confirm your address. (You can't create projects until your email is verified.) If asked to personalize, you can click \"Skip personalization.\"",
          note:
            "Because you used your USC email, GitHub may now show a \"Join GitHub Education\" banner or button on your home page. You don't need to act on it here — claiming that benefit is exactly what the next chapter walks you through. Just continue below.",
        },
      ],
    },

    // ===================== STAGE 4: free student AI benefits =====================
    {
      id: "github-education",
      num: 4,
      title: "Claim your free student AI benefits",
      intro:
        "Two free student offers: GitHub Education (free Copilot completions) and $100 of OpenAI Codex credits. Claim both now — they can approve in the background.",
      steps: [
        {
          id: "why",
          title: "Why this matters",
          body:
            "The course's main coding agent is OpenAI Codex, which you already have through USC's ChatGPT Edu account. These two student offers round that out: GitHub Education makes Copilot's in-editor code completions free, and OpenAI gives students $100 of Codex credits — your backup for when the Edu account's limits run out.",
        },
        {
          id: "apply",
          title: "GitHub Education: open the application and click \"Start an application\"",
          link: {
            href: "https://github.com/settings/education/benefits",
            text: "Open GitHub Education benefits",
          },
          body:
            "This is the \"Join GitHub Education\" offer you may have seen on your home page after signing up. Verify with your USC email when asked. If GitHub recognizes the school, approval can take just minutes.",
        },
        {
          id: "fallback",
          title: "If the email check doesn't work",
          body:
            "Upload a document showing your name, USC, and a recent date (within ~6 months): a photo of your student ID, your class schedule, your transcript, or an enrollment letter. A person reviews it.",
        },
        {
          id: "chatgpt-personal",
          title: "Create a personal ChatGPT account (non-USC email)",
          link: { href: "https://chatgpt.com/", text: "Open chatgpt.com and sign up" },
          body:
            "Your USC email belongs to the school's ChatGPT Edu workspace, so the student credits need a separate personal account. Sign up with a personal email (Gmail etc.) — the free plan is fine.",
        },
        {
          id: "codex-credits",
          title: "Claim your $100 of Codex student credits",
          link: { href: "https://chatgpt.com/codex/students/", text: "Open the Codex student offer" },
          body:
            "Signed in to your personal account, claim the offer; it verifies your student status with your USC email. 2,500 credits ($100 of Codex use) land on the account and last 12 months.",
          note:
            "Claim now even though you won't use it yet — the offer may not last all semester. Use your Edu account first; switch to this one only when its limits run out.",
        },
        {
          id: "dont-wait",
          title: "Don't wait — keep going",
          body:
            "Approval can take a while. That's fine. Submit both applications, then continue to the next chapter and keep installing. Come back when the approval emails arrive.",
          note: "You do NOT need to wait for approval to finish the rest of setup.",
        },
      ],
    },

    // ===================== STAGE 5: install the core software =====================
    {
      id: "core-software",
      num: 5,
      title: "Install the core software",
      intro: `Install VS Code, git, and the GitHub tool. This is the only chapter that may ask for a password. Use the ${term}.`,
      steps: [
        ...installCoreSteps,
        {
          id: "gh-login",
          title: "Sign in to GitHub from the terminal",
          body: "Run this and answer the prompts:",
          commands: [
            { code: "gh auth login" },
            { code: "gh auth status", caption: "Then confirm it worked:" },
          ],
          whatYouSee:
            "Pick, in order: GitHub.com → HTTPS → Yes → Login with a web browser. Copy the one-time code, press Enter, paste it in the browser, click Authorize. Then gh auth status shows your username.",
          didntWork:
            "If the browser didn't open, copy the link it printed and open it yourself. If the code expired, run gh auth login again for a fresh one.",
        },
        {
          id: "git-config",
          title: "Finish your Git setup",
          body: "Connect Git to GitHub and tell it who you are. Replace the name and email with your own (use the email on your GitHub account).",
          commands: [
            { code: "gh auth setup-git", caption: "Let GitHub handle Git sign-ins:" },
            {
              code: 'git config --global user.name "Your Name"\ngit config --global user.email "you@email.com"',
              caption: "Your real name and GitHub email:",
            },
            { code: "git config --global init.defaultBranch main", caption: "Default branch = main:" },
          ],
          whatYouSee:
            "These print nothing when they work. Check with: git config --global user.name — it should show the name you set.",
        },
      ],
    },

    // ===================== STAGE 6: Python + AI tools =====================
    {
      id: "python-ai",
      num: 6,
      title: "Set up Python and your AI tools",
      intro: "No password needed from here on. All copy-and-paste.",
      steps: [
        {
          id: "uv",
          title: "Install uv (it manages Python for you)",
          commands: [{ code: uvInstall }],
          body: "Paste this, then close and reopen your terminal so it's recognized.",
          whatYouSee: "After reopening, run uv --version — you should see a version number.",
        },
        {
          id: "ai-clis",
          title: "Install the Codex command-line tool",
          body: "Codex is the coding agent we use in class. Paste this:",
          commands: aiTools,
          explain:
            "Claude Code is optional and is not included in the course — it needs its own paid plan. You can add it later from the Extras page. Skip it for now.",
        },
        {
          id: "course-toolchain",
          title: "Prove your toolchain works — clone the setup test",
          body:
            "Now check that git, Python, and uv all work together. You'll clone a tiny PUBLIC test repo (it's not course material — just a check), install its packages, and run a one-line program. Copy each line, top to bottom:",
          commands: [
            { code: "cd ~/dso576", caption: "Go to your course folder:" },
            { code: "pwd", caption: `Check you're there — this should print ${pwdInDso576}` },
            {
              code: `git clone ${SETUP_TEST_REPO_CLONE}`,
              caption: "Clone the setup test repo:",
            },
            { code: `cd ${SETUP_TEST_FOLDER}`, caption: "Step into it:" },
            { code: "pwd", caption: `Check again — this should now END in "/${SETUP_TEST_FOLDER}".` },
            {
              code: "uv sync",
              caption: "Install the Python packages (takes about a minute — progress lines are normal):",
            },
            { code: "uv run hello.py", caption: "Run the test program:" },
          ],
          whatYouSee:
            'The last line prints: "SUCCESS — Python … and pandas … are working." (with your version numbers filled in). Seeing SUCCESS means Python and pandas are set up. Check this step off only after you see that line.',
          didntWork:
            "\"No such file or directory\" on cd ~/dso576 → make the folder first: mkdir ~/dso576, then cd ~/dso576 again. uv sync fails or uv not found → close and reopen the terminal (so uv is recognized) and re-run. Still stuck → use the \"Stuck on a step?\" help.",
          explain:
            "uv sync reads the repo's lock file and installs the EXACT package versions the course uses, so everyone's Python is identical. hello.py just prints a line to confirm Python and pandas load.",
        },
        {
          id: "extensions",
          title: "Add the VS Code extensions",
          body:
            "In VS Code, open Extensions (Ctrl/Cmd + Shift + X). Search each name, check the publisher, click Install:",
          whatYouSee:
            "Python (Microsoft) · Jupyter (Microsoft) · GitHub Copilot (GitHub) · Codex / ChatGPT (OpenAI) · Excel Viewer (MESCIUS / GrapeCity).",
          note: "Watch for copycats — the publisher must be Microsoft, GitHub, or OpenAI.",
        },
        {
          id: "signin-ai",
          title: "Sign in to the AI assistants",
          body:
            "In VS Code: click the Codex icon → \"Sign in with ChatGPT\" using your USC SSO — the Edu account is your primary Codex access. Then click the Copilot icon → sign in with GitHub (it powers the in-editor completions).",
          explain:
            "Use the Edu account until its limits run out, then sign Codex in to your personal account and use the student credits. If those run out too, a $20/month ChatGPT plan covers the rest of the semester — with careful use you may never need it. Gemini is also available at gemini.google.com with your USC SSO; optional.",
        },
      ],
    },

    // ===================== STAGE 7: check everything works =====================
    {
      id: "verify",
      num: 7,
      title: "Check everything works",
      intro: "One command checks every tool at once. When it all passes, you're ready.",
      steps: [
        {
          id: "check",
          title: "Run the setup check",
          body: `From inside the ${SETUP_TEST_FOLDER} folder you cloned in the last chapter, run:`,
          commands: [
            { code: `cd ~/dso576/${SETUP_TEST_FOLDER}`, caption: "Make sure you're in the test folder:" },
            { code: "bash check_setup.sh", caption: "Run the all-in-one check:" },
          ],
          whatYouSee:
            "It prints PASS or FAIL for each tool — git, gh, uv, Python (via uv), pandas, VS Code's `code` command, and codex. When they all pass you'll see: \"ALL CHECKS PASSED … ready for DSO-576\".",
          didntWork:
            "Each FAIL line names the tool that isn't working — go back to the chapter that installed it and redo that step, then run bash check_setup.sh again. Still stuck after a retry → use the \"Stuck on a step?\" help (bottom of the page) to open Setup & IT help.",
        },
        {
          id: "done",
          title: "Your tools are ready",
          body:
            "When check_setup.sh says ALL CHECKS PASSED, your laptop is fully set up for the course. Two short chapters left: sign in (optional) and the Pre-Course Survey.",
        },
      ],
    },

    // ===================== STAGE 8: sign in & find your course material =====================
    {
      id: "course-material",
      num: 8,
      title: "Sign in & find your course material",
      intro: "Optional sign-in now — and where each week's work lives from here on.",
      steps: [
        {
          id: "account",
          title: "Sign in to save your work (optional)",
          body:
            "You can do this now or later — setup is complete either way, and you can finish without an access code. Signing in just saves your quiz and in-class work to your account. Have your code already (it arrives by USC email, subject \"DSO-576 access code\")? Sign in below.",
          widget: "account",
        },
        {
          id: "hw-pointer",
          title: "Your home base each week: the HW page",
          body:
            "From the first week on, everything you need each week — the repo to clone, that week's instructions, and what's due — is on the HW page. That's your home base: check it every week. (Nothing to clone from here — your course material shows up there once you're signed in.)",
          link: { href: "/hw", text: "Open the HW page" },
          note:
            "The test repo you cloned earlier was only to check your tools — it isn't course material. Your real weekly repos come from the HW page.",
        },
      ],
    },

    // ===================== STAGE 9: Pre-Course Survey (last required step) =====================
    {
      id: "pre-course-survey",
      num: 9,
      title: "Answer the Pre-Course Survey",
      intro: "A ~5-minute Brightspace survey — the last thing to do.",
      steps: [
        {
          id: "survey",
          title: "Complete the Pre-Course Survey on Brightspace",
          body:
            "On Brightspace, open the Pre-Course Survey and complete it (~5 minutes). It collects your preferred name and background, your project preferences, and your GitHub username — which is how you get access to the course repos after week 2.",
          link: { href: BRIGHTSPACE_URL, text: "Open Brightspace" },
          note:
            "Give the same GitHub username you created earlier. Submitting this early means your repo access is ready before the week-2 flip to private repos. Check this step off once you've submitted it.",
        },
      ],
    },
  ];

  // Flag the must-do steps. Walk-through mode shows a checkbox on these and
  // counts them in the progress bar so students don't skip something important.
  const ESSENTIAL_IDS = new Set([
    "make-folder", // created the ~/dso576 course folder
    "verify", // created + verified GitHub account
    "apply", // started GitHub Education
    "chatgpt-personal", "codex-credits", // personal ChatGPT account + $100 student credits
    "xcode", "homebrew-1", "apt", "vscode", "git", "gh", "git-gh", // installs (per-OS)
    "gh-login", "git-config", // sign in + git identity
    "uv", "ai-clis", "course-toolchain", "extensions", "signin-ai", // python + AI tools (course-toolchain = clone test repo + uv sync + hello.py)
    "check", // confirm every tool passes
    "survey", // Pre-Course Survey (last required step)
  ]);
  for (const s of stages) {
    if (s.optional) continue;
    for (const st of s.steps) if (ESSENTIAL_IDS.has(st.id)) st.essential = true;
  }
  return stages;
}

// The OPTIONAL add-ons, moved off the required pathway onto /setup/extras
// (Peng, 2026-07-27). Finishing the main /setup page is "done"; these are here
// when a student needs them. Rendered by app/setup/extras/page.tsx.
export function getExtras(os: OS): Stage {
  return {
    id: "extras",
    num: "★",
    title: "Optional add-ons",
    intro: "You don't need these to start class — most are set up together in class. Here when you need them.",
    optional: true,
    steps: [
      {
        id: "claude",
        title: "Claude Code (optional, needs your own paid plan)",
        body:
          "Not required and not provided by the course — instruction focuses on Codex. It needs its own paid plan (Pro, $20/mo; no free tier). If your free Codex options run out, this is an alternative to a $20/month ChatGPT plan — though the ChatGPT plan comes with more generous Codex usage.",
        commands: [
          {
            code:
              os === "windows"
                ? "irm https://claude.ai/install.ps1 | iex"
                : "curl -fsSL https://claude.ai/install.sh | bash",
            caption: "Install Claude Code",
          },
        ],
        explain:
          "After installing, run claude inside your project folder to start it, and claude doctor to check its health. Ask it to explain an error, plan before editing, or review changes.",
      },
      {
        id: "postgres",
        title: "PostgreSQL database",
        body:
          "The course Python packages already let you connect to a PostgreSQL database (installed by uv sync). For a database on your own machine, install a local server:",
        commands: [
          {
            code:
              os === "mac"
                ? "brew install postgresql@16\nbrew services start postgresql@16"
                : os === "windows"
                ? "winget install --id PostgreSQL.PostgreSQL.16 -e"
                : "sudo apt install -y postgresql",
            caption: "Local PostgreSQL server (optional)",
          },
        ],
        explain:
          "When connecting from Python with SQLAlchemy, use a URL that starts with postgresql+psycopg:// (not just postgresql://) — otherwise it looks for the old psycopg2 driver and fails.",
      },
      {
        id: "supabase",
        title: "Supabase (free hosted database) — recommended for the team project",
        body:
          "Supabase gives your team a free PostgreSQL database in the cloud, so your deployed app can read and write data without anyone running a server. Set up together in class; here's the short version.",
        link: { href: "https://supabase.com/dashboard", text: "Open the Supabase dashboard" },
        explain:
          "Sign in with GitHub → New project (pick a strong database password and save it). In the project: Connect → copy the connection string. In Python, swap the prefix to postgresql+psycopg:// and connect with SQLAlchemy. Keep the password out of your code — put it in a .env file (already git-ignored in the course project).",
        note:
          "Use the connection string's password, never the service-role key, from app code. Share the project with teammates under Project Settings → Team.",
      },
      {
        id: "deploy",
        title: "Deploy your app (team project)",
        body:
          "The team project must be a live, deployed app. Two free options, both set up in class: Streamlit Community Cloud (share.streamlit.io) and Hugging Face Spaces (huggingface.co/spaces). Both deploy straight from a GitHub repo.",
      },
      {
        id: "node",
        title: "Node.js (only if you add JavaScript / Next.js work)",
        body:
          "Nothing in the core setup needs Node. If a later project uses JavaScript, install the current LTS:",
        commands: [
          {
            code:
              os === "mac"
                ? "brew install node"
                : os === "windows"
                ? "winget install --id OpenJS.NodeJS.LTS -e"
                : "# Use a version manager like fnm — see the Help page",
          },
        ],
      },
    ],
  };
}
