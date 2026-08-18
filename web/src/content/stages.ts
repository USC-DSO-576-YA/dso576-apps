import type { Stage } from "./types";
import {
  CODE_EMAIL_SUBJECT,
  OS,
  OS_LABEL,
  PRE_COURSE_SURVEY_URL,
  SETUP_TEST_REPO_CLONE,
  SETUP_TEST_FOLDER,
} from "./site";

// Build the full guided pathway for a given operating system.
// All OS-conditional content is resolved here so the UI just renders.
export function getStages(os: OS): Stage[] {
  const term = os === "windows" ? "PowerShell" : "Terminal";
  const osName = OS_LABEL[os];

  // ---- "Meet your computer" chapter: open the terminal (per-OS) ----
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

  // ---- "Install the core software" chapter (per-OS) ----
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
            why: "Apple Silicon only (M1–M4) — makes brew work in new terminal windows. Intel Macs skip this.",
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
            title: "Install VS Code, git, and the GitHub tool",
            why: "Your editor plus the two command-line tools the course needs.",
            body: "Paste this whole block — the two lines install one after the other:",
            commands: [
              {
                code: "brew install --cask visual-studio-code\nbrew install git gh",
              },
            ],
            note: "If brew says \"command not found\", do the Apple Silicon step above first.",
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
            title: "Install VS Code, Git, and the GitHub tool",
            why: "Your editor plus the two command-line tools the course needs.",
            body: "Windows has a built-in installer called winget. Paste this whole block — the three lines install one after the other:",
            commands: [
              {
                code: "winget install --id Microsoft.VisualStudioCode -e\nwinget install --id Git.Git -e\nwinget install --id GitHub.cli -e",
              },
            ],
            note: "Git is required — don't skip it. If a line says a package is already installed, that's fine.",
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

  // ---- "Set up Python and your AI tools" chapter (per-OS installers) ----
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
          note:
            "Write your username and password somewhere safe. You'll sign in again later, from the terminal, when you install the core software — and the Pre-Course Survey at the end of this guide asks for the username.",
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
      // NO ESSENTIAL STEPS (2026-08-17) — deliberately, and NOT via
      // `optional: true`, which is reserved for chapters that live off the
      // required stepper entirely (getExtras / /setup/extras; asserted by
      // stages.test.ts). This chapter stays ON the pathway, because both offers
      // are worth claiming — it simply stops counting.
      //
      // Why: both are extras on top of the ChatGPT Edu account every student
      // already has, and GitHub Education additionally requires being ON
      // CAMPUS, which a student setting up at home cannot satisfy at all.
      // Marking these steps essential left them with unchecked must-do boxes
      // and a progress bar stuck below 100% through no fault of their own,
      // which is what generated the support email. With no essential steps,
      // stageComplete() is vacuously true, so the chapter never gates the next
      // one and the pathway reads as finished without it.
      intro:
        "BOTH OF THESE ARE OPTIONAL — the course works fully without them. Two free student offers: GitHub Education (free Copilot completions) and $100 of OpenAI Codex credits. They are nice extras on top of the ChatGPT Edu account you already have. Claim them if they go smoothly; skip this whole chapter if they do not, and come back another day. Two things trip people up: apply for GitHub Education while ON CAMPUS with your VPN OFF, and claim the $100 on a PERSONAL ChatGPT account, never your USC one.",
      steps: [
        {
          id: "why",
          title: "Why this matters — and when to skip it",
          body:
            "The course's main coding agent is OpenAI Codex, which you already have through USC's ChatGPT Edu account. That is what we use in class, and it is already yours. These two student offers are EXTRAS on top of it: GitHub Education makes Copilot's in-editor code completions free, and OpenAI gives students $100 of Codex credits as a backup for when the Edu account's limits run out.\n\nNeither is required. Nothing later in setup depends on them, no assignment needs them, and check_setup.sh does not test for them.",
          note:
            "So: if you are away from campus, or either application gives you trouble, SKIP THIS CHAPTER and move on. GitHub Education in particular needs you to be on campus, so the natural time is before or after our first class. You are not behind, and you do not need to email anyone about it — come back when you are on campus and it takes two minutes.",
        },
        {
          id: "apply-from-campus",
          title: "Apply FROM CAMPUS, with location turned on — and no VPN",
          body:
            "Read this before you click. GitHub verifies that you are physically near the campus you claim, and it does that through your BROWSER'S LOCATION — the pop-up asking to share your location. Getting this wrong is the most common reason students are rejected, and no document fixes it.\n\nThree rules:\n\n1. **Apply while you are on campus.** If you are not on campus right now, do this chapter later — before or after our first class is perfect. Nothing else in setup depends on it.\n2. **Allow the location pop-up** when your browser asks. If you blocked it before, turn it back on for github.com in your browser settings and reload.\n3. **Turn any VPN OFF.** GitHub's own instructions say you may not use a VPN when applying for these benefits — one will get you rejected.",
          note:
            "This is the opposite of most USC systems, where the VPN is what gets you in. Not here: for GitHub Education, the VPN is what keeps you out. If you were already rejected, disconnect any VPN, allow location, get to campus, and reapply \u2014 GitHub\u2019s own troubleshooting tells rejected students to reapply.",
          link: {
            href: "https://docs.github.com/en/education/about-github-education/github-education-for-students/apply-to-github-education-as-a-student",
            text: "GitHub's own application instructions",
          },
        },
        {
          id: "apply",
          title: "GitHub Education: open the application and click \"Start an application\"",
          link: {
            href: "https://github.com/settings/education/benefits",
            text: "Open GitHub Education benefits",
          },
          body:
            "On campus, with location allowed and no VPN (previous step), open the application. This is the \"Join GitHub Education\" offer you may have seen on your home page after signing up. Verify with your USC email when asked. GitHub\u2019s instructions are explicit: \"If the application asks for an academic email, you must add and verify one on your GitHub account before applying\" \u2014 so add your @usc.edu address under Settings \u2192 Emails and click the confirmation link BEFORE you start. If GitHub recognizes the school, approval can take just minutes.",
        },
        {
          id: "fallback",
          title: "If the email check doesn't work",
          body:
            "GitHub accepts any of these: a picture of your school ID showing a CURRENT ENROLLMENT DATE, your class schedule, your transcript, or an affiliation/enrollment verification letter. In practice a class schedule or an enrollment letter is easiest, because most ID cards carry no enrollment date and the date is the part that matters \u2014 your Web Registration schedule saved as a PDF works well. A person reviews it.",
          note:
            "Distance-learning or genuinely unable to reach campus? GitHub asks for dated proof that your program is remote. That is not us — DSO-576 meets in person, so the simple answer is to apply from campus. You can reapply after fixing whatever was wrong \u2014 GitHub\u2019s own troubleshooting tells rejected students to reapply.",
        },
        {
          id: "two-accounts",
          title: "First, understand: you will have TWO ChatGPT accounts",
          body:
            "This trips people up, so read it before clicking anything. You end up with two separate ChatGPT accounts, and the $100 goes on the SECOND one:\n\n1. Your USC ChatGPT Edu account — the one you sign in to with USC SSO. USC pays for it. This is your everyday Codex access.\n\n2. A personal ChatGPT account — signed up with a NON-USC email (Gmail, Outlook, whatever you use personally). This is the only account that can hold the free $100 of student Codex credits.",
          note:
            "READ THIS TWICE \u2014 this mistake costs you the $100 permanently. OpenAI grants the credits only on \"a ChatGPT Free, Go, Plus, or Pro plan\" \u2014 a USC ChatGPT Edu account is none of those, so it can never receive them. And the student check runs ONCE: it is \"one credit offer per student\", verified through a service called SheerID against you personally rather than against an email address. OpenAI's own terms say they \"aren't able to reset the SheerID verification process or transfer your eligibility to a different account.\" So if you verify while signed in to your USC Edu account, you have spent your one verification on an account that cannot hold the credits — you do not get another, and the $100 is simply gone. Sign in to the PERSONAL account first, every time.",
        },
        {
          id: "chatgpt-personal",
          title: "Create a personal ChatGPT account — use a NON-USC email",
          link: { href: "https://chatgpt.com/", text: "Open chatgpt.com and sign up" },
          body:
            "This is a SEPARATE account from your USC ChatGPT Edu account, and it is the only one that can hold the free $100 of student Codex credits — they cannot be added to the Edu account. Sign up at chatgpt.com with a personal email: Gmail, Outlook, iCloud, anything that is NOT your @usc.edu address. The free plan is fine; do not pay for anything. If you are already signed in to ChatGPT with USC SSO, sign out first (or use a private/incognito window), or you will land back on the Edu account without noticing.",
          note:
            "If you SIGNED UP with your USC email but have not yet run the student verification, you are fine — just make a personal account now and verify from that one. It is the VERIFICATION step that is one-shot, not the signup. (Already ran verification on the USC account? See \"I claimed the $100 on the wrong account\" on the Help page.)",
        },
        {
          id: "codex-credits",
          title: "Claim your $100 of Codex student credits (from the personal account)",
          link: { href: "https://chatgpt.com/codex/students/", text: "Open the Codex student offer" },
          body:
            "STOP and check one thing before you click, because this step cannot be undone: look at the top-right of chatgpt.com and confirm it shows your PERSONAL account, not the USC one. If you are unsure, sign out and sign back in with the personal email, or use a private/incognito window. Only then open the offer and claim it.\n\nIt asks for your USC email to prove you are a student — that is only the student check, and the credits still land on whichever account you are signed in to. 2,500 credits ($100 of Codex use) arrive and last 12 months.",
          note:
            "So your USC email is used TWICE, for two different things: to sign in to the Edu account, and to prove student status for this offer. Only the second one happens here. Claim it now even though you will not use it yet — the offer may not last all semester. Use your Edu account first; switch to this one only when its limits run out.",
        },
        {
          id: "dont-wait",
          title: "Skip or wait — either way, keep going",
          body:
            "Approval can take a while, and that is fine. Submit what you can, then continue to the next chapter and keep installing. Come back when the approval emails arrive.\n\nIf you could not apply at all — off campus, an application that keeps failing, a verification that will not go through — that is also fine. Move on. Neither offer is needed to finish setup or to start the course.",
          note:
            "You do NOT need to wait for approval, and you do NOT need either offer, to finish the rest of setup. Please do not let this chapter block you or become something to email about — bring it to office hours or the first class and we will sort it out in person.",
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
          why: "Let GitHub handle Git sign-ins and stamp your commits with your name — edit the name and email to your own first.",
          body: "Connect Git to GitHub and tell it who you are. Replace the name and email with your own (use the email on your GitHub account), then paste the whole block:",
          commands: [
            {
              code:
                'gh auth setup-git\ngit config --global user.name "Your Name"\ngit config --global user.email "you@email.com"\ngit config --global init.defaultBranch main',
              caption: "Edit the name and email, then paste all four lines:",
            },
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
          why: "Installs uv, the course's Python manager — then close and reopen your terminal so it's recognized.",
          commands: [{ code: uvInstall }],
          body: "Paste this, then close and reopen your terminal so it's recognized.",
          whatYouSee: "After reopening, run uv --version — you should see a version number.",
        },
        {
          id: "ai-clis",
          title: "Install the Codex command-line tool",
          why: "Codex is the AI coding agent we use in class — this installs its command-line tool.",
          body: "Codex is the coding agent we use in class. Paste this:",
          commands: aiTools,
          explain:
            "Claude Code is optional and is not included in the course — it needs its own paid plan. You can add it later from the Extras page. Skip it for now.",
        },
        {
          id: "course-toolchain",
          title: "Prove your toolchain works — clone the setup test",
          why: "Clones a tiny public test repo and installs every library the course and your AI agents will use, then runs a one-line check.",
          body:
            "Now check that git, Python, and uv all work together. You'll clone a tiny PUBLIC test repo (not course material — just a check) and, with one command, install every library the course and your AI agents will use — pandas and numpy, plotting (matplotlib, plotly, seaborn, altair), both Excel readers, a database driver, and Streamlit. Copy each line, top to bottom:",
          commands: [
            { code: "cd ~/dso576", caption: "Go to your course folder:" },
            { code: "pwd", caption: `Check you're there — this should print ${pwdInDso576}` },
            {
              code: `git clone ${SETUP_TEST_REPO_CLONE}\ncd ${SETUP_TEST_FOLDER}`,
              caption: "Clone the setup test repo and step into it:",
            },
            { code: "pwd", caption: `Check again — this should now END in "/${SETUP_TEST_FOLDER}".` },
            {
              code: "uv sync",
              caption: "Install every course library (takes about a minute — progress lines are normal):",
            },
            { code: "uv run hello.py", caption: "Run the test program:" },
            {
              code: "uv run streamlit hello",
              caption:
                "Try Streamlit (we use it in class) — a demo app opens in your browser. Press Ctrl+C in the terminal to stop it and get your prompt back:",
            },
          ],
          whatYouSee:
            'hello.py prints "SUCCESS — Python … and pandas … are working." (with your version numbers). Then uv run streamlit hello opens a demo app in your browser — that means Streamlit works; press Ctrl+C to close it. Check this step off after you see SUCCESS and the demo app.',
          didntWork:
            "\"No such file or directory\" on cd ~/dso576 → make the folder first: mkdir ~/dso576, then cd ~/dso576 again. uv sync fails or uv not found → close and reopen the terminal (so uv is recognized) and re-run. Streamlit demo won't stop → click the terminal and press Ctrl+C. Still stuck → use the \"Stuck on a step?\" help.",
          explain:
            "uv sync reads the repo's lock file and installs the EXACT package versions the course uses, so everyone's Python is identical — pandas/numpy, the plotting libraries, both Excel readers, the PostgreSQL driver, and Streamlit. hello.py confirms Python and pandas load; streamlit hello confirms the web-app framework runs.",
        },
        {
          id: "extensions",
          title: "Install the VS Code extensions",
          why: "The five editor add-ons the course uses: Python, notebooks, the two AI assistants, and a data-file viewer.",
          body:
            "In VS Code, open Extensions (Ctrl/Cmd + Shift + X). Search each name, confirm the publisher, and click Install:",
          list: [
            "Python — publisher Microsoft",
            "Jupyter — publisher Microsoft",
            "GitHub Copilot — publisher GitHub",
            "OpenAI Codex (shown as “Codex – ChatGPT”) — publisher OpenAI",
            "Excel Viewer — publisher MESCIUS (formerly GrapeCity)",
          ],
          note: "Watch for copycats — the publisher must be Microsoft, GitHub, or OpenAI (Excel Viewer: MESCIUS).",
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
      intro: "One command checks every tool at once — the last install step.",
      steps: [
        {
          id: "check",
          title: "Run the setup check",
          body:
            os === "windows"
              ? `This one step needs **Git Bash**, not PowerShell — \`bash\` is not a PowerShell command, so running it there gives "bash is not recognized". Press the Windows key, type Git Bash, open it, and paste this:`
              : `From inside the ${SETUP_TEST_FOLDER} folder you cloned in the last chapter, run:`,
          commands: [
            {
              code: `cd ~/dso576/${SETUP_TEST_FOLDER}\nbash check_setup.sh`,
              caption: "Go to the test folder and run the all-in-one check:",
            },
          ],
          whatYouSee:
            "It prints PASS or FAIL for each of 16 checks — git, gh, uv, Python, pandas, numpy, streamlit, the plotting libraries (matplotlib/plotly/seaborn, altair), both Excel readers, SQLAlchemy plus a live query, the PostgreSQL drivers, requests, ipykernel, VS Code's `code` command, and codex. When they all pass you'll see: \"ALL CHECKS PASSED (16/16) … ready for DSO-576\".",
          didntWork:
            "Each FAIL line names the check that isn't working — go back to the chapter that installed it and redo that step, then run bash check_setup.sh again. Still stuck after a retry → use the \"Stuck on a step?\" help (bottom of the page) to open Setup & IT help.",
        },
        {
          id: "done",
          title: "Your tools are ready",
          body:
            "When check_setup.sh says ALL CHECKS PASSED (16/16), your laptop is fully set up for the course. Two short chapters left: introduce yourself, then sign in and find your weekly home base.",
        },
      ],
    },

    // ===================== STAGE 8: Pre-Course Survey =====================
    // Sits AFTER the whole install pathway and BEFORE the finish line (Peng,
    // 2026-08-16). The student has a working laptop by now, so the survey is
    // the last thing they OWE rather than a detour mid-install; it still lands
    // before the sign-in chapter so the pathway ends on "your home base is /hw".
    // The GitHub username it asks for was created back in chapter 3 — the
    // username step tells them to write it down for exactly this reason.
    //
    // Copy tracks the LIVE form. It briefly carried a "read the intro first"
    // framing when the survey opened with a course orientation; that intro was
    // removed on 2026-08-17, so the copy went back to the questions themselves.
    // RE-READ the form whenever it is reissued (OPERATIONS.md §4.5).
    {
      id: "pre-course-survey",
      num: 8,
      title: "Introduce yourself",
      intro:
        "Four minutes — how your instructor gets to know you before day one.",
      steps: [
        {
          id: "survey",
          title: "Submit the Pre-Course Survey",
          why: "Four minutes; it carries the GitHub username that gets you into the course repos.",
          body:
            "Your preferred name, your background, what you want most from the course, and how much Python and AI-agent experience you have. Your instructor reads these and forms project teams from them, so answer the open questions like a person, not a form.",
          link: { href: PRE_COURSE_SURVEY_URL, text: "Open the Pre-Course Survey" },
          note:
            "One field has to be exact: your GitHub username — it's how you're invited to the course repos when they turn private after week 2, so a typo means the invite goes nowhere. Run gh auth status if you're not sure what you picked.",
          didntWork:
            "The survey opens in a new tab — if nothing happened, your browser may have blocked the popup, so allow it and click again. Already submitted it and want to fix your username? Submit the survey a second time with the correct one, and tell your instructor.",
        },
      ],
    },

    // ===================== STAGE 9: sign in & find your course material (the finish line) =====================
    {
      id: "course-material",
      num: 9,
      title: "Sign in & find your course material",
      intro: "The finish line: optional sign-in, and where each week's work lives from here on.",
      steps: [
        {
          id: "account",
          title: "Sign in to save your work (optional)",
          why: "Optional — signing in saves your quiz and in-class work to your account. You can finish setup without an access code.",
          body:
            `You can do this now or later — setup is complete either way, and you can finish without an access code. Signing in just saves your quiz and in-class work to your account. Have your code already (it arrives by USC email, subject \"${CODE_EMAIL_SUBJECT}\")? Sign in below.`,
          widget: "account",
        },
        {
          id: "hw-pointer",
          title: "Your home base each week: the HW page",
          body:
            "From here on, each week's repo and what's due live on the HW page — that's your home base, so check it every week. (Nothing to clone here.)",
          note:
            "The test repo you cloned earlier was only to check your tools — it isn't course material. Your real weekly repos come from the HW page.",
        },
      ],
    },
  ];

  // Flag the must-do steps. Walk-through mode shows a checkbox on these and
  // counts them in the progress bar so students don't skip something important.
  const ESSENTIAL_IDS = new Set([
    "make-folder", // created the ~/dso576 course folder
    "verify", // created + verified GitHub account
    "survey", // Pre-Course Survey (after the install pathway, before the finish line)
    // NOT here: "apply" / "chatgpt-personal" / "codex-credits". The free-offer
    // chapter is optional (it needs campus, and neither offer is required to do
    // the course), so it must not appear as an unfinished obligation.
    "xcode", "homebrew-1", "apt", "vscode", "gh", // installs (per-OS; mac+win merge VS Code/git/gh into "vscode")
    "gh-login", "git-config", // sign in + git identity
    "uv", "ai-clis", "course-toolchain", "extensions", "signin-ai", // python + AI tools (course-toolchain = clone test repo + uv sync + hello.py + streamlit)
    "check", // confirm every tool passes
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
  const postgresInstall =
    os === "mac"
      ? "brew install postgresql@16\nbrew services start postgresql@16"
      : os === "windows"
      ? "winget install --id PostgreSQL.PostgreSQL.16 -e"
      : "sudo apt install -y postgresql";
  const supabaseCli =
    os === "mac"
      ? "brew install supabase/tap/supabase"
      : os === "windows"
      ? "scoop bucket add supabase https://github.com/supabase/scoop-bucket.git\nscoop install supabase"
      : "# Grab the latest .deb from github.com/supabase/cli/releases, then:\nsudo dpkg -i supabase_*.deb";
  const nodeInstall =
    os === "mac"
      ? "brew install node"
      : os === "windows"
      ? "winget install --id OpenJS.NodeJS.LTS -e"
      : "sudo apt install -y nodejs npm";
  const claudeInstall =
    os === "windows"
      ? "irm https://claude.ai/install.ps1 | iex"
      : "curl -fsSL https://claude.ai/install.sh | bash";

  return {
    id: "extras",
    num: "★",
    title: "Optional add-ons",
    intro:
      "You don't need these to start class, and most are set up together in class — but you'll likely reach for them during the term. Ordered by how soon you'll want each. Each has a quick check so you don't reinstall something you already have.",
    optional: true,
    steps: [
      // 1. PostgreSQL — the local server (the psycopg2 DRIVER is already tested in required setup).
      {
        id: "postgres",
        title: "PostgreSQL — you'll probably need it",
        body:
          "The database the course uses. The Python driver is already installed and tested by the setup check, so this is only about running a database server on your own machine. You may already have it from your SQL class — check first, and install only if the check fails:",
        commands: [
          { code: "psql --version", caption: "Already have it? This prints a version — if so, skip the install:" },
          { code: postgresInstall, caption: "Not installed — install and start a local PostgreSQL server:" },
        ],
        explain:
          "When connecting from Python with SQLAlchemy, use a URL that starts with postgresql+psycopg:// (not just postgresql://) — otherwise it looks for the old psycopg2 driver and fails.",
      },
      // 2. Supabase — free hosted database.
      {
        id: "supabase",
        title: "Supabase — a free hosted database (recommended for the team project)",
        body:
          "Supabase gives your team a free PostgreSQL database in the cloud, so your deployed app can read and write data without anyone running a server. Create a free account, then optionally install the CLI to manage it from the terminal:",
        link: { href: "https://supabase.com/dashboard", text: "Create a free Supabase account" },
        commands: [
          { code: supabaseCli, caption: "Optional — install the Supabase CLI:" },
          { code: "supabase --version", caption: "Verify the CLI:" },
        ],
        explain:
          "In the dashboard: New project (save the database password) → Connect → copy the connection string. In Python, swap the prefix to postgresql+psycopg:// and connect with SQLAlchemy. Keep the password in a .env file (already git-ignored in the course project), and use the connection-string password — never the service-role key — from app code. Share the project with teammates under Project Settings → Team.",
      },
      // 3. Vercel — optional website deploys (needs Node).
      {
        id: "vercel",
        title: "Vercel — optional, for deploying websites",
        body:
          "A fast way to put a website online. Optional, and it needs Node.js. Check for Node, install it if missing, then install the Vercel CLI and verify:",
        commands: [
          { code: "node --version", caption: "Vercel needs Node.js — this should print a version:" },
          { code: nodeInstall, caption: "No Node? Install the LTS first:" },
          { code: "npm install -g vercel", caption: "Install the Vercel CLI:" },
          { code: "vercel --version", caption: "Verify:" },
        ],
        explain:
          "From your project folder, run vercel to deploy. Vercel shines for JavaScript/Next.js sites; for Python/Streamlit apps prefer Streamlit Community Cloud or Hugging Face Spaces (below).",
      },
      // 4. Hugging Face Spaces — one-liner pointer (Streamlit runs via the DOCKER SDK, not a Streamlit SDK option).
      {
        id: "hf-spaces",
        title: "Hugging Face Spaces — free hosting for your Streamlit app",
        body:
          "A free place to deploy your Streamlit app straight from a GitHub repo, alongside Streamlit Community Cloud (share.streamlit.io). No install — create a Space from the website. We set this up together in class.",
        link: { href: "https://huggingface.co/spaces", text: "Open Hugging Face Spaces" },
        note:
          "On Spaces, run a Streamlit app with the Docker SDK (a Dockerfile) — not the \"Streamlit\" SDK option, which is more limited.",
      },
      // 5. Claude Code — LAST. You already have Codex.
      {
        id: "claude",
        title: "Claude Code — a second AI coding agent (only if you're curious)",
        body:
          "You already have Codex, so you don't need this. Claude Code is an alternative terminal coding agent with its own paid plan (Pro, $20/mo; no free tier). Install it only if you want to try it, then check its health:",
        commands: [
          { code: claudeInstall, caption: "Install Claude Code:" },
          { code: "claude doctor", caption: "Verify (checks its health):" },
        ],
        explain:
          "Run claude inside a project folder to start it. If your free Codex options run out, this is one alternative to a $20/month ChatGPT plan — though the ChatGPT plan comes with more generous Codex usage.",
      },
    ],
  };
}
