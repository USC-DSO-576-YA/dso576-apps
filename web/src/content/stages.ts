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
  // "the Terminal" reads right; "the PowerShell" does not. One phrase, so a
  // sentence can name the app naturally on every OS (2026-08-17: the Windows
  // pages shipped "Use the PowerShell." and "Open the PowerShell").
  const theTerm = os === "windows" ? "PowerShell" : "the Terminal";
  const osName = OS_LABEL[os];

  // ---- "Meet your computer" chapter: open the terminal (per-OS) ----
  const openTerminal =
    os === "mac"
      ? "Press Cmd + Space, type Terminal, and press Enter. A text window opens — this is where you paste commands."
      : os === "windows"
      ? "Press the Windows key, type PowerShell, and open Windows PowerShell. This is where you paste commands."
      : "Press Ctrl + Alt + T. A text window (the terminal) opens. This is where you paste commands.";

  // Paste keys are per-OS on purpose. Ctrl + V does NOT paste in most Linux
  // terminals (GNOME Terminal, Konsole) — it is Ctrl + Shift + V there, and
  // the old shared "Cmd/Ctrl + V" line sent every Linux student to a key that
  // does nothing. A per-OS page should also never hedge with "Cmd/Ctrl".
  const pasteHow =
    os === "windows"
      ? "Click the Copy button on this site, then click in the PowerShell window and right-click (or press Ctrl + V) to paste, then press Enter to run. If a block has several lines, press Enter again if the last one is still sitting on the prompt."
      : os === "mac"
      ? "Click the Copy button on this site, then click in the Terminal window and press Cmd + V to paste, then press Enter to run. If a block has several lines, press Enter again if the last one is still sitting on the prompt."
      : "Click the Copy button on this site, then click in the terminal window and press Ctrl + Shift + V to paste — terminals use Shift for paste, so plain Ctrl + V usually does nothing. Then press Enter to run — and again if the last line of a multi-line block is still sitting on the prompt.";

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
              "Installing software is what needs your admin password — that's expected here.",
            note:
              "When you type your password, nothing shows up on screen — no dots, no stars. That is normal. Type it and press Enter.",
          },
          {
            id: "xcode",
            title: "Install Apple's command-line tools",
            why: "Apple's compiler tools, which Homebrew needs. A popup may appear — click Install and wait.",
            body: "Paste this and press Enter. If a popup appears, click Install and wait for it to finish.",
            commands: [{ code: "xcode-select --install" }],
            whatYouSee:
              "Either a popup asking to install, or a message that the tools are already installed. Both are fine.",
            helpLink: {
              id: "xcode-clt-unavailable",
              text: "\u201cNot currently available from the Software Update server\u201d? \u2192",
            },
          },
          {
            id: "homebrew-1",
            title: "Install Homebrew",
            why: "Installs Homebrew, the tool every later brew line uses. It pauses for RETURN and then your password.",
            body:
              "Homebrew installs software on a Mac. Paste this whole line — it's the official, safe installer. It pauses once and asks you to press RETURN, then asks for your password (nothing shows as you type), and takes a few minutes.",
            commands: [
              {
                code: '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"',
              },
            ],
            whatYouSee:
              "Several minutes of text, ending with \"Installation successful!\" and a \"Next steps:\" list. Those next steps are exactly what the following step hands you — you are in the right place.",
          },
          {
            id: "homebrew-2",
            // ESSENTIAL, and titled as a do-this (2026-08-17). Homebrew's own
            // installer PRINTS these two lines and does not run them, so on
            // Apple Silicon — effectively the whole cohort now — every later
            // brew command dies with "command not found" until they are run.
            // The old title ("Turn on Homebrew (Apple Silicon Macs: M1–M4)")
            // read as an aside for a minority, and the step had no checkbox.
            title: "Finish the Homebrew install",
            why: "Homebrew prints these lines rather than running them — without them, brew is \"command not found\" from here on. Intel Macs can skip.",
            body:
              "Homebrew doesn't quite finish by itself. Run this block so brew works in this window and every new one. **Skip it only if your Mac has an Intel chip.**",
            commands: [
              {
                code: 'echo >> ~/.zprofile\necho \'eval "$(/opt/homebrew/bin/brew shellenv)"\' >> ~/.zprofile\neval "$(/opt/homebrew/bin/brew shellenv)"',
              },
              { code: "brew --version", caption: "Then check it worked:" },
            ],
            whatYouSee:
              "The first block prints nothing at all — that is success, not a failure. The check prints a version number.",
            explain: "Not sure whether your Mac is Apple Silicon or Intel? Apple menu → About This Mac. \"Apple M…\" = run this step. \"Intel\" = skip it.",
            didntWork:
              "Run brew --version. A version number means you're set. \"command not found\" → close and reopen the Terminal and try again.",
          },
          {
            id: "vscode",
            title: "Install VS Code, Git, and the GitHub tool",
            why: "Your editor plus the two command-line tools the course needs.",
            body: "Paste this whole block — the two lines install one after the other:",
            commands: [
              {
                code: "brew install --cask visual-studio-code\nbrew install git gh",
              },
            ],
            note: "If brew says \"command not found\", do the \"Finish the Homebrew install\" step above first.",
            whatYouSee:
              "Lots of progress text. Yellow **Warning:** lines are fine — only a line starting with **Error:** means something failed.",
            didntWork:
              "Already had VS Code? Then brew stops with \"It seems there is already an App at /Applications/Visual Studio Code.app\" and skips it — which later makes the setup check fail on the code command. Run brew install --cask visual-studio-code --force to let brew adopt the copy you already have, then re-run brew install git gh.",
          },
        ]
      : os === "windows"
      ? [
          {
            id: "admin-pw",
            title: "Heads up: Windows may ask permission to install",
            beginnerOnly: true,
            body:
              "Windows may pop up \"Do you want to allow this app to make changes?\" — click Yes.",
          },
          {
            id: "vscode",
            title: "Install VS Code, Git, and the GitHub tool",
            why: "Your editor plus the two command-line tools the course needs.",
            body: "Windows has a built-in installer called winget. Paste this whole block — the three lines install one after the other:",
            commands: [
              {
                code:
                  "winget install --id Microsoft.VisualStudioCode -e --accept-source-agreements\nwinget install --id Git.Git -e --accept-source-agreements\nwinget install --id GitHub.cli -e --accept-source-agreements",
              },
            ],
            note: "Git is required — don't skip it.",
            whatYouSee:
              "Each line shows a download and then \"Successfully installed\". A line saying the package is already installed is fine too.",
            helpLink: {
              id: "winget-not-found",
              text: "\u201cwinget is not recognized\u201d? \u2192",
            },
          },
          {
            id: "reopen",
            // ESSENTIAL on Windows (2026-08-17): the very next step runs
            // `gh auth login`, which fails with "not recognized" until the
            // window is reopened. It was un-checkboxed, so it read as optional.
            title: "Close and reopen PowerShell",
            why: "Windows only finds the tools you just installed in a window opened after the install.",
            body:
              "Fully close the PowerShell window and open a new one. This lets Windows find the tools you just installed — without it, the next step reports gh as \"not recognized\".",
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
            why: "Refreshes the package list and installs the command-line basics everything later depends on.",
            body:
              "Two commands, one at a time — the first asks for your password straight away, so don't paste them together.",
            // wget is here for the GitHub-CLI fallback in the help page, which
            // uses GitHub's own install block and starts with wget.
            commands: [
              {
                code: "sudo apt update",
                caption: "First, refresh the list of available software (it asks for your password — nothing appears as you type):",
              },
              {
                code: "sudo apt install -y curl wget git build-essential",
                caption: "Then install the basics:",
              },
            ],
            note:
              "These commands are for **Ubuntu or Debian** (and anything based on them), which is what most people mean by Linux here. On Fedora, Arch or similar, use your own package manager for the same tools — or ask your instructor.\n\nIf a purple full-screen box asks which services to restart, press Tab to reach <Ok> and Enter. That is Ubuntu being tidy, not something broken.",
            whatYouSee:
              "Pages of text scrolling past, ending with the prompt coming back. \"N packages can be upgraded\" is information, not an error.",
          },
          {
            id: "vscode",
            title: "Install VS Code (your editor)",
            body: "Easiest option, works on most systems:",
            commands: [{ code: "sudo snap install --classic code" }],
            helpLink: {
              id: "vscode-linux-deb",
              text: "No snap on your system? Install from the .deb instead \u2192",
            },
          },
          {
            id: "gh",
            title: "Install the GitHub tool",
            commands: [{ code: "sudo apt install -y gh" }],
            whatYouSee: "Text scrolling past, ending without a line starting \"E:\".",
            // Was a prose pointer ("see the Help page article …"), which made
            // the reader go and hunt for it. A helpLink opens that exact answer.
            helpLink: {
              id: "gh-linux-source",
              text: "Old version, or apt can’t find gh? Install from GitHub’s own source →",
            },
            didntWork:
              "Run gh --version. If it prints a version you're done. If apt couldn't find it, or the version is old, use GitHub's official package source — the help link above has the exact commands.",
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
            "Go top to bottom. You copy and paste each command — you don't need to understand them. The important steps have a checkbox: tick them as you go, and the next chapter unlocks once a chapter's boxes are all ticked.",
        },
        {
          id: "safety",
          title: "If a step doesn't work",
          body:
            "Most steps have a \"Didn't work?\" helper, and the Help page covers the common snags. Experienced? Use \"Show all commands\" up top to skip the hand-holding.",
        },
      ],
    },

    // ===================== STAGE 2: Meet your computer =====================
    // The STAGE is no longer beginnerOnly (2026-08-17) — only its explainer
    // steps are. Reason: "make-folder" creates ~/dso576, and chapter 6 then
    // runs `cd ~/dso576` and clones into it. When the whole chapter was hidden
    // from condensed ("Show all commands") mode, an experienced student was
    // never told to create that folder and hit "No such file or directory" on
    // a step whose failure was two chapters away from its cause. Condensed
    // mode now shows this chapter with exactly one thing in it: the mkdir.
    {
      id: "terminal",
      num: 2,
      title: "Meet your computer",
      intro: "The terminal, and the one folder where all your course work lives.",
      steps: [
        {
          id: "what-terminal",
          beginnerOnly: true,
          title: "What the terminal is",
          body:
            os === "windows"
              ? "A terminal is a window where you type commands instead of clicking. On Windows it is called PowerShell — that is the one we use. It looks plain, but it's just a place to paste the lines this guide gives you."
              : "The terminal is a window where you type commands instead of clicking. It looks plain, but it's just a place to paste the lines this guide gives you.",
        },
        {
          id: "open-terminal",
          beginnerOnly: true,
          title: os === "windows" ? "Open PowerShell" : `Open the ${term}`,
          body: openTerminal,
        },
        {
          id: "run-command",
          beginnerOnly: true,
          title: "How to run a command",
          body: pasteHow,
        },
        {
          id: "done-command",
          beginnerOnly: true,
          title: "How to tell a command finished",
          body:
            "When a command is done, the prompt (the short text with a blinking cursor) comes back and waits for you. If it's still printing text, just wait.",
        },
        {
          id: "invisible-pw",
          beginnerOnly: true,
          title: "Closing the terminal never loses your work",
          body:
            `This guide will ask you to close and reopen ${theTerm} several times. That undoes nothing — reopening is how the window learns about software you just installed, and it is the single most common fix in this whole guide.`,
        },
        {
          id: "make-folder",
          title: "Make your course folder",
          why: "Creates ~/dso576 — the folder every clone in this guide happens inside.",
          body:
            "Everything you copy down from GitHub this term — the word for it is \"cloning\" — lives in one folder called dso576. Make it and step into it, copying each line top to bottom:",
          commands: [
            { code: "mkdir ~/dso576", caption: "Create the folder:" },
            { code: "cd ~/dso576", caption: "Step into it:" },
            { code: "pwd", caption: "Check where you are:" },
          ],
          whatYouSee: `The last command (pwd) prints ${pwdInDso576} If it does, you're standing inside your course folder — that's exactly where every clone below happens.`,
          didntWork:
            os === "windows"
              ? "\"An item with the specified name … already exists\" just means the folder was already there — that's fine, run cd ~/dso576 anyway. If pwd doesn't end in dso576, run cd ~/dso576 again."
              : "\"File exists\" on mkdir just means the folder was already there — that's fine, run cd ~/dso576 anyway. If pwd doesn't end in dso576, run cd ~/dso576 again.",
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
      intro: "Git tracks changes to code; GitHub is the website that stores it. The account is free — and if you already have one, use that: GitHub allows only one personal account per person.",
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
            "Enter your USC email (the @usc.edu one). Using your school email is what makes the free student benefits in the next chapter quick to claim.",
        },
        {
          id: "username",
          title: "Pick a professional username",
          body:
            "Choose a password, then a username you wouldn't mind a future employer seeing — your real name or initials work well.",
          note:
            `Write your username and password somewhere safe. Later, a step you run in ${theTerm} opens a **browser** page to sign you in — you will need them there — and the Pre-Course Survey at the end of this guide asks for the username.`,
        },
        {
          id: "verify",
          title: "Verify your email",
          body:
            "GitHub emails you a code. Enter it to confirm your address. (You can't create projects until your email is verified.) If asked to personalize, you can click \"Skip personalization.\"",
          note:
            "Because you used your USC email, GitHub may now show a \"Join GitHub Education\" banner or button on your home page. You don't need to act on it here — claiming that benefit is exactly what the next chapter walks you through. Just continue below.",
          helpLink: {
            id: "github-2fa",
            text: "Asked to set up two-factor authentication? \u2192",
          },
        },
      ],
    },

    // ===================== STAGE 4: free student AI benefits =====================
    // REWRITTEN 2026-08-17 for length. The chapter had grown to nine steps that
    // each restated the same four facts (optional / on-campus / personal
    // account / don't wait), which is how you get students who read none of
    // them. Each fact is now stated ONCE, at the point of use, and the two
    // expensive mistakes get a loud `warning` instead of another paragraph.
    {
      id: "github-education",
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
      // which is what generated the support email. With no essential steps the
      // chapter contributes nothing to the progress bar and never gates the
      // next one — but note that the second half of that only became true on
      // 2026-08-17. This comment used to claim stageComplete() was "vacuously
      // true" for an essential-less chapter; it is not (it falls back to an
      // `__ack` key written only by the chapter's Next button), so chapter 5
      // stayed locked for anyone who skipped this one without clicking Next.
      // Pathway.tsx's `firstIncomplete` now ignores essential-less chapters.
      num: 4,
      title: "Claim your free student AI benefits",
      intro:
        "Two optional extras — the course runs fine without either. GitHub Education unlocks Copilot Student: unlimited autocomplete — the grey suggested text as you type — instead of the free tier's monthly cap. (Copilot's chat and agent features stay capped either way, and class runs primarily on Codex — so this one is a nice-to-have, not something the course depends on.) OpenAI gives students in the US and Canada $100 of Codex credits, stacked onto the personal ChatGPT account you'll be signing Codex in with for now.",
      steps: [
        {
          id: "skip-if-away",
          title: "Off campus? Skip the GitHub Education part",
          body:
            "The application checks where you are, and applying **from campus** is the reliable way to pass that check — so the natural time for that is right before or after our first class. Nothing later in setup depends on it. The $100 Codex credits further down work from anywhere, so you can do those now.",
          note:
            "Approval takes a few days whenever you apply, so applying early does not speed it up — and a pending application is not something to email about.",
        },
        {
          id: "apply-from-campus",
          title: "GitHub Education: apply from campus",
          link: {
            href: "https://github.com/settings/education/benefits",
            text: "Start your application",
          },
          body:
            "The form checks where you are, using your **browser's location pop-up**. Two things to get right:\n\n1. **Allow** the pop-up (re-enable it for github.com if you blocked it).\n2. Turn any **VPN off**.",
          warning: {
            title: "The VPN rule is backwards from every other USC system",
            body:
              "Everywhere else at USC the VPN is what gets you in. Here it is what keeps you out — it puts you somewhere other than campus. Rejections for this are common, so turn it off first.",
          },
          helpLink: {
            id: "education-pending",
            text: "Rejected, or still pending? \u2192",
          },
        },
        {
          id: "fallback",
          title: "If the application asks for a document",
          body:
            "GitHub accepts a school ID showing a **current enrollment date**, your class schedule, a transcript, or an enrollment letter. What has worked for this class: the **enrollment letter**, international students included; if that gets rejected, international students have succeeded with the **I-20**. (Most ID cards carry no enrollment date, and the date is the part they check.)\n\nAnd if it keeps failing, let it go for now — nothing in the first few weeks needs it, and you can apply again any time.",
        },
        {
          // GitHub's own docs: "Approval and Copilot activation are separate
          // steps", and "If only paid options appear, do not complete a
          // purchase." An approved student who opens VS Code, is offered a
          // paid Copilot plan and buys it has paid for something they already
          // have — the one place in this chapter where the mistake costs money.
          id: "activate-copilot",
          title: "Approved? You still have to switch Copilot on",
          body:
            "Go back to your benefits page, find the student developer resources, and follow the prompts to activate Copilot.",
          link: {
            href: "https://github.com/settings/education/benefits",
            text: "Activate Copilot on your benefits page",
          },
          warning: {
            title: "If you are offered a paid Copilot plan, don’t buy it",
            body:
              "Activation can take a few days to finish after approval, and until it does, GitHub — or VS Code later, once you have installed it — may offer you a trial or a checkout page instead. GitHub’s own instruction is to wait and try again rather than pay.",
          },
        },
        {
          id: "two-accounts",
          title: "The $100 credits: you need a SECOND ChatGPT account",
          body:
            "OpenAI offers this to students **enrolled at a university in the US or Canada and living there when you claim it** — where you are from does not matter. If that is you, you will have two accounts:\n\n1. Your **USC ChatGPT Edu** account — the one USC already gives you, which you sign in to with your USC login (the same single sign-on as MyUSC). Nothing to create — and once USC switches it on (not yet, for most new students), it becomes your first-choice Codex sign-in, with the personal account as backup. If your USC email gets asked for a **verification code** instead of the USC sign-in, don't create an account — see the help link below.\n2. A **personal** account, signed up with a non-USC email — the only one that can hold the $100.",
          warning: {
            title: "Claiming this on your USC account loses the $100 for good",
            body:
              "OpenAI grants the credits only on a Free, Go, Plus or Pro plan — an Edu account is none of those. The student check also runs **once**, tied to you rather than to an email, and OpenAI cannot reset or transfer it. Verify on the wrong account and there is no second try.",
          },
          helpLink: {
            id: "chatgpt-edu-not-enabled",
            text: "Your USC email asks for a verification code? \u2192",
          },
        },
        {
          id: "chatgpt-personal",
          title: "Create the personal account",
          link: { href: "https://chatgpt.com/", text: "Open chatgpt.com and sign up" },
          body:
            "Sign up with a non-USC email (Gmail, Outlook, iCloud); the free plan is fine. This is the **separate** account — the $100 cannot land on your USC Edu one. If you are already signed in with USC SSO, sign out first or use a private window, or you land back on the Edu account without noticing.",
          note:
            "Signing UP with your USC email is harmless and fixable. It is the VERIFICATION in the next step that cannot be undone.",
        },
        {
          id: "codex-credits",
          title: "Claim the $100",
          link: { href: "https://chatgpt.com/codex/students/", text: "Open the Codex student offer" },
          body:
            "**Check the top-right of https://chatgpt.com shows your personal account**, then claim the offer. It asks for your USC email — that is only the student check; the credits land on whichever account you are signed in to. 2,500 credits — that is the $100 — good for 12 months.",
          note:
            "Then check it actually landed. On https://chatgpt.com, click your picture in the top right → Settings, and find the credits or usage panel: it should show 2,500 credits. Check that same top-right corner still shows your **personal** account while you look. If nothing landed, ask your instructor — do NOT run the student check again from another account, because that is the part you only get once.",
          didntWork:
            "The claim page errors, loops, or won't verify? What worked in class: keep the personal account you created, but run the claim from a **different browser** (Safari, say) or a **private/incognito window** — sign in to that same personal account there, then do the claim and the USC verification from that clean window. Old USC sign-ins in your everyday browser can get in the way.",
          helpLink: {
            id: "credits-wrong-account",
            text: "Already claimed it on the wrong account? \u2192",
          },
        },
      ],
    },

    // ===================== STAGE 5: install the core software =====================
    {
      id: "core-software",
      num: 5,
      title: "Install the core software",
      intro: `The tools the course runs on — and the only chapter that needs your admin password. Use ${theTerm}.`,
      steps: [
        ...installCoreSteps,
        {
          id: "gh-login",
          title: `Sign in to GitHub from ${theTerm}`,
          why: `Signs ${theTerm} in to your GitHub account so Git can push and pull without asking every time. Answer the prompts: GitHub.com → HTTPS → Y → Login with a web browser.`,
          body:
            "Run the first line, then answer four questions. Most of them are little menus: use the **↑ / ↓ arrow keys** to move the highlight and press **Enter** — clicking and typing don't work in them. Answer, in order: **GitHub.com** → **HTTPS** → **Y** (that one you type) → **Login with a web browser**.",
          commands: [
            { code: "gh auth login" },
            { code: "gh auth status", caption: "Once the prompt comes back, confirm it worked:" },
          ],
          whatYouSee:
            "A one-time code. Press Enter, paste the code into the browser page that opens, and click Authorize. Then gh auth status prints your username.",
          helpLink: {
            id: "gh-wrong-account",
            text: "Signed in as the wrong GitHub account? \u2192",
          },
          didntWork:
            "If the browser didn't open, copy the link it printed and open it yourself. If the code expired, run gh auth login again for a fresh one.",
        },
        {
          // ONE COMMAND PER BLOCK, on purpose (2026-08-17). This used to be a
          // single four-line block captioned "Edit the name and email, then
          // paste all four lines" — an instruction a student cannot follow:
          // the block on this page is not editable, and a multi-line paste
          // runs its earlier lines immediately (PowerShell) or arrives as one
          // buffer to run wholesale (zsh). Either way "Your Name" is what got
          // saved. Pasting ONE line leaves the cursor on it, so the student
          // really can edit the quoted part before pressing Enter.
          id: "git-config",
          title: "Finish your Git setup",
          why: "Connects Git to GitHub and stamps your commits with your name — two of these lines need your own name and email typed in.",
          body:
            "Git records every change you save as a \"commit\" and labels each one with a name and email — so it needs yours. Paste these **one at a time**, and on **lines 2 and 3** replace the quoted text with your own before you press Enter. The cursor lands at the end of the line and **clicking won't move it**: press **←** to walk back past the closing quote, hold **Backspace** to delete the placeholder, type yours, then press Enter. Keep the quotation marks.",
          commands: [
            {
              code: "gh auth setup-git",
              caption: "1. Let GitHub handle Git sign-ins for you (paste as-is):",
            },
            {
              code: 'git config --global user.name "Your Name"',
              caption: "2. Paste, then replace Your Name with your real name — then press Enter:",
            },
            {
              code: 'git config --global user.email "you@email.com"',
              caption:
                "3. Paste, then replace you@email.com with the email on your GitHub account — then press Enter:",
            },
            {
              code: "git config --global init.defaultBranch main",
              caption: "4. Paste as-is:",
            },
            {
              code: "git config --global user.name",
              caption: "5. Check it saved — this should print YOUR name:",
            },
          ],
          whatYouSee:
            "Lines 1–4 print nothing at all when they work — that is success, not a failure.",
          didntWork:
            'Does line 5 print "Your Name" instead of yours? You pasted without editing. Just run lines 2 and 3 again with your real name and email — the last value wins, and nothing is broken.',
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
          why: `Installs uv, the course's Python manager — then close and reopen ${theTerm} so it's recognized.`,
          commands: [
            { code: uvInstall },
            { code: "uv --version", caption: `After reopening ${theTerm}, check it:` },
          ],
          body: `Paste this, then close and reopen ${theTerm} so it's recognized.`,
          whatYouSee: "A version number, like uv 0.9.7.",
          // Same antivirus false positive as the Codex installer: both are
          // `irm ... | iex` on Windows, and McAfee blocks the SHAPE, so a
          // student blocked here needs the same answer. Elsewhere the failure
          // is the same PATH-until-you-reopen one.
          helpLink:
            os === "windows"
              ? {
                  id: "antivirus-blocks-installer",
                  text: "Antivirus blocked it? “This script contains malicious content” →",
                }
              : {
                  id: "command-not-found",
                  text: "“uv: command not found” after reopening? →",
                },
        },
        {
          id: "ai-clis",
          title: "Install the Codex command-line tool",
          why: "Codex is the AI coding agent we use in class — this installs its command-line tool.",
          body: `Paste this, then close and reopen ${theTerm} — like uv, codex is only recognized in a window opened after the install.`,
          commands: [
            ...aiTools,
            { code: "codex --version", caption: `After reopening ${theTerm}, check it:` },
          ],
          whatYouSee:
            "A version number. \"command not found\" nearly always means the window is older than the install — close it completely and open a new one.",
          // Per-OS. The antivirus answer is about McAfee/Defender blocking the
          // `irm ... | iex` SHAPE, which is a PowerShell construct \u2014 it shipped
          // on the macOS and Linux pages too (2026-08-17), where that error
          // cannot occur. What mac/linux students actually hit here is the
          // installer dropping the binary in ~/.local/bin, which the shell
          // they already have open does not know about.
          helpLink:
            os === "windows"
              ? {
                  id: "antivirus-blocks-installer",
                  text: "Blocked by antivirus again? Same fix as the last step \u2192",
                }
              : {
                  id: "command-not-found",
                  text: "\u201ccodex: command not found\u201d when you try it? \u2192",
                },
          explain:
            "Wondering about Claude Code? It is a different AI coding agent, not part of this course, and it needs its own paid plan. It is on the Extras page if you want to try it later.",
        },
        {
          id: "course-toolchain",
          title: "Prove your tools work together — clone the setup test repo",
          why: "Clones the setup test repo and installs every library the course uses, then runs it once to prove Python works.",
          body:
            "Now check that Git, Python, and uv all work together. You'll clone the setup test repo — not course material, just a check — and install every library the course uses with one command. Copy each line, top to bottom:",
          commands: [
            { code: "cd ~/dso576", caption: "Go to your course folder:" },
            { code: "pwd", caption: `Check you're there — this should print ${pwdInDso576}` },
            {
              code: `git clone ${SETUP_TEST_REPO_CLONE}\ncd ${SETUP_TEST_FOLDER}`,
              caption: "Clone the setup test repo and step into it:",
            },
            { code: "pwd", caption: `Check again — this should now END in "${os === "windows" ? "\\" : "/"}${SETUP_TEST_FOLDER}".` },
            {
              code: "uv sync",
              caption:
                "Install every course library (about a minute — pages of progress lines are normal, ending in a summary like \"Installed 40 packages\"):",
            },
            { code: "uv run hello.py", caption: "Run the test program:" },
            {
              code: "uv run streamlit hello",
              caption:
                "Try Streamlit — we use it in class. The first run stops at an Email: prompt; that is not an error — press Enter on the empty field and the demo opens in your browser:",
            },
          ],
          whatYouSee:
            'hello.py prints "SUCCESS — Python … and pandas … are working." (with your version numbers). Streamlit then greets you with "Welcome to Streamlit!" and an **Email:** prompt — that is not an error and nothing is stuck; press Enter on the empty field and the demo app opens in your browser. To close it, come back to the terminal and press Ctrl+C.',
          didntWork:
            `"No such file or directory" on cd ~/dso576 → make the folder first: mkdir ~/dso576, then cd ~/dso576 again. uv sync fails or uv not found → close and reopen ${theTerm} (so uv is recognized) and re-run. Still stuck → use the "Stuck on a step?" help.`,
          helpLink: {
            id: "uv-add-failed",
            text: "uv sync showed an error? \u2192",
          },
          explain:
            "uv sync installs the EXACT versions from the repo's lock file, so everyone's Python is identical. hello.py confirms Python and pandas load; streamlit hello confirms the web-app framework runs.",
        },
        {
          id: "extensions",
          title: "Install the VS Code extensions",
          why: "The editor add-ons the course uses: Python, notebooks, the two AI assistants, and a data-file viewer. Copilot may already be built into your VS Code — check that one rather than install it.",
          body: `Open VS Code first: ${
            os === "mac"
              ? "press Cmd + Space, type Visual Studio Code, and press Enter"
              : os === "windows"
                ? "press the Windows key, type Visual Studio Code, and press Enter"
                : "find it in your applications menu"
          }. Then open Extensions with ${
            os === "mac" ? "Cmd" : "Ctrl"
          } + Shift + X — a panel opens down the left with a search box at the top. Search each name and click Install:`,
          // COPILOT IS LAST, AND IS A CHECK RATHER THAN AN INSTALL (2026-08-22).
          // VS Code 1.116 (2026-04-15) made Copilot Chat a BUILT-IN extension:
          // "New users no longer need to install any extension." So searching
          // the Marketplace for "GitHub Copilot" returns only "GitHub Copilot
          // Chat", marked Built-in, with a gear where the Install button would
          // be — a student hunted for that button, could not find it, and
          // wrote in. Phrased as LOOK FIRST, not "nothing to install", because
          // the old GitHub.copilot listing is still live on the Marketplace and
          // anyone on a pre-1.116 VS Code does still install it normally. The
          // word on screen ("Built-in") is what tells them which case they are
          // in, so the copy hands them that word rather than a version number.
          list: [
            "Python (publisher: Microsoft)",
            "Jupyter (publisher: Microsoft)",
            "Codex – OpenAI’s coding agent (publisher: OpenAI)",
            "Spreadsheet Viewer, for Excel files (publisher: MESCIUS)",
            "GitHub Copilot (publisher: GitHub) — **look before you install this one.** Recent VS Code ships Copilot already, so the search may find only **GitHub Copilot Chat**. Check what it says next to the name: **Built-in**, with a gear instead of a blue Install button, means you have it and there is nothing to do. If you do get an Install button, click it like the others.",
          ],
          note: "Check the **publisher** on each one, not just the name — copycats use near-identical titles, and for some of these the copycat ranks above the real extension in search.",
          whatYouSee:
            "Every one of them ends up showing a gear icon where the blue Install button was — that is your confirmation. On Copilot that gear may be there from the start, next to the word \"Built-in\"; that counts as done.",
          didntWork:
            "Searching **GitHub Copilot** brings up only **GitHub Copilot Chat**, with no Install button? Look for **Built-in** beside the name. If it is there, your VS Code already ships Copilot — the two are one extension in recent versions — so there is nothing to click and you can go on to signing in. If instead you see a blue Install button, this is an older VS Code: click it, and install **GitHub Copilot Chat** too.",
        },
        {
          id: "signin-ai",
          title: "Sign in to the AI assistants",
          body:
            "Both live in the strip of icons down the far left edge of VS Code. Click the **Codex** icon → \"Sign in with ChatGPT\" — **for now, use your personal ChatGPT account** (Codex comes with a free account, and most USC ones aren't switched on yet). Then click the **Copilot** icon → sign in with GitHub, which powers the in-editor completions.",
          note:
            "Personal is just the for-now choice: once USC switches your ChatGPT Edu account on — which could be as soon as the first week or two — sign Codex in with the USC account first and keep the personal one, with its credits, as backup. Later in the term you'll switch between the two as limits run out. The tell for whether yours is on yet: entering your USC email at https://chatgpt.com should send you to the **USC sign-in page** (the same login as MyUSC); an emailed **verification code** instead means not yet — don't create an account with your USC email, and if you accidentally did, don't delete it. Details at the help link below.",
          helpLink: {
            id: "chatgpt-edu-not-enabled",
            text: "A verification code instead of the USC sign-in, or Codex missing? \u2192",
          },
          explain:
            "Over the semester you'll switch Codex between your personal and USC accounts depending on which has usage left.",
        },
        {
          // 2026-08-18 (Peng, post-orientation): students met ONE Codex (the
          // panel) and then class used the OTHER (the CLI in a terminal).
          // Name both here, teach the class layout once, and push the
          // when-to-use-which detail to the FAQ.
          id: "codex-two-ways",
          title: "Codex comes two ways: the panel and the terminal",
          why: "The icon you just signed in to is the chat panel. The same account also powers the codex command in a terminal \u2014 the full agent we drive in class. Meet it once now.",
          body:
            "What you just signed in to is the Codex **panel** \u2014 a chat pane beside your code. Codex also runs **in the terminal**, and that version is the full coding agent we drive in class. Meet it now:\n\n1. In VS Code, open the built-in terminal: **Terminal \u2192 New Terminal** (or Ctrl + `, the key above Tab \u2014 on a Mac that is the Control key, not Command).\n2. Drag the Terminal tab to the **right half of the window** until it docks there \u2014 code on the left, Codex on the right, the layout we use in class. (Menu route: View \u2192 Appearance \u2192 Panel Position \u2192 Right.)\n3. Type `codex` and press Enter. If it asks you to sign in, pick \"Sign in with ChatGPT\" and use the **same account you signed the panel in with**.",
          whatYouSee:
            "Codex greets you in the terminal and waits for an instruction. That's all we need today \u2014 you can close the terminal pane and move on.",
          helpLink: {
            id: "codex-panel-vs-cli",
            text: "Panel vs terminal \u2014 which one, when? \u2192",
          },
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
          // `why` is what survives condensed ("Show all commands") mode, which
          // drops `body` on any step that has commands. On Windows the body
          // carries a HARD requirement — run this in Git Bash, not PowerShell —
          // so without a `why` the expert view silently told Windows students
          // to paste `bash` into PowerShell (2026-08-17). The Git Bash
          // instruction now lives in BOTH; they never render together.
          why:
            os === "windows"
              ? "Runs one script that checks all 16 tools — in **Git Bash**, not PowerShell (Windows key → type Git Bash → open it). PowerShell's `bash`, if it has one, is the wrong one."
              : "Runs one script that checks all 16 tools at once, inside the setup test repo.",
          body:
            os === "windows"
              ? `This one step needs **Git Bash**, not PowerShell. Git Bash came with Git, which you installed in the last chapter, so you already have it: press the Windows key, type Git Bash, open it, and paste this:`
              : "This runs inside the setup test repo you cloned in the last chapter — the first line takes you there, so it works from any terminal window:",
          commands: [
            {
              code: `cd ~/dso576/${SETUP_TEST_FOLDER}\nbash check_setup.sh`,
              caption: "Run the setup check:",
            },
          ],
          whatYouSee:
            "A PASS or FAIL line for each of the 16 things the course needs — the tools you installed, plus the Python libraries uv sync brought in — ending with \"ALL CHECKS PASSED (16/16) … ready for DSO-576\".",
          // Per-OS. Both of these FAQ answers used to be the Windows one on all
          // three pages (2026-08-17) \u2014 a macOS student was offered a fix for a
          // PowerShell error that cannot happen on a Mac. Mac and Linux get the
          // answer that fits the failure they would actually hit.
          helpLink:
            os === "windows"
              ? {
                  id: "windows-wsl-bash",
                  text: "Almost every line says FAIL? \u2192",
                }
              : {
                  id: "check-fails",
                  text: "Some lines say FAIL? \u2192",
                },
          didntWork:
            os === "windows"
              ? "Some lines say FAIL? That is normal on a first run — see \"Some lines of the setup check say FAIL\" on the Help page. The fix is nearly always closing every terminal window and running it again.\n\nBut if **almost every line** fails, including tools you just watched install, you are probably running it in PowerShell rather than Git Bash — see the help link above. Still failing after that → use the \"Stuck on a step?\" help at the bottom of the page."
              : "Still failing after a retry → use the \"Stuck on a step?\" help at the bottom of the page.",
        },
        {
          id: "done",
          title: "Your tools are ready",
          body:
            "That's the install done — your laptop is ready for the course. Two short chapters left.",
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
          why: "It carries the GitHub username that gets you into the course repos.",
          body:
            "It asks for your preferred name, your background, what you want most from the course, and how much Python and AI-agent experience you have. Your instructor reads these and forms project teams from them, so answer the open questions like a person, not a form.",
          link: { href: PRE_COURSE_SURVEY_URL, text: "Open the Pre-Course Survey" },
          note:
            "One field has to be exact: your GitHub username — it's how you're invited to the course repos when they turn private after week 2, so a typo means the invite goes nowhere. Run gh auth status if you're not sure what you picked. (GitHub Education approval doesn't matter here — the plain account is all the survey needs.)",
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
      intro: "The finish line: sign in, and where each week's work lives from here on.",
      steps: [
        {
          // KEEP THIS SHORT. The widget below it (AccountStep) already says
          // what signing in does, and the sign-in card inside that says where
          // the code comes from. Before 2026-08-17 this step said "optional",
          // "saves your quiz and in-class work" and "arrives by USC email,
          // subject …" — and then the widget said all three again, and the
          // card a third time. One screen, the same two facts four times.
          id: "account",
          title: "Sign in to save your work (optional)",
          why: "Optional — sign in to save your quiz and in-class work. Setup is complete without it.",
          body:
            "Setup is complete without an access code — signing in is what saves your quiz and in-class work to your account. Do it now if you have your access code, or later once it arrives by USC email.",
          widget: "account",
        },
        {
          id: "hw-pointer",
          title: "Your home base each week: the HW page",
          body:
            "From here on, each week's repo and what's due live on the HW page. Check it every week.",
          note:
            "The setup test repo you cloned earlier only checked your tools; it isn't course material.",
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
    "reopen", // Windows only — gh auth login fails until PowerShell is reopened
    "homebrew-2", // mac only — Apple Silicon has no working brew until this runs
    "gh-login", "git-config", // sign in + git identity
    "uv", "ai-clis", "course-toolchain", "extensions", "signin-ai", "codex-two-ways", // python + AI tools (course-toolchain = clone test repo + uv sync + hello.py + streamlit)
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
      ? 'brew install postgresql@16\nbrew services start postgresql@16\necho \'export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"\' >> ~/.zprofile\neval "$(/opt/homebrew/bin/brew shellenv)"'
      : os === "windows"
      ? "winget install --id PostgreSQL.PostgreSQL.16 -e"
      : "sudo apt install -y postgresql";
  // Versioned Homebrew formulae are keg-only — installed, but deliberately not
  // symlinked onto PATH — and the winget PostgreSQL package declares no
  // Commands: key, so neither platform gives you `psql` for free. Say so, or
  // the verify command below looks like a failed install.
  const postgresPathNote =
    os === "mac"
      ? "The last two lines are the point: `postgresql@16` is installed but deliberately left off your PATH, so without them `psql` stays \"command not found\" even though the database is running."
      : os === "windows"
      ? "The Windows installer does not add `psql` to your PATH. Either use the **SQL Shell (psql)** shortcut in the Start menu, or add `C:\\Program Files\\PostgreSQL\\16\\bin` to your PATH and reopen PowerShell."
      : undefined;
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
        note: postgresPathNote,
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
          "A free place to deploy your Streamlit app straight from a GitHub repo, alongside Streamlit Community Cloud (https://share.streamlit.io). No install — create a Space from the website. We set this up together in class.",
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
