// IT Help Hub entries. To add a new troubleshooting article, copy one object
// and fill it in — no other code changes needed.

import type { OS } from "./site";
import { LOST_CODE_STEPS } from "@/lib/core/identifier";
import { CODE_EMAIL_SUBJECT } from "./site";

/** The /help sections, in render order. */
export const HELP_GROUPS = [
  { id: "install", title: "Installing the tools" },
  { id: "github", title: "GitHub" },
  { id: "python", title: "Python and the setup check" },
  { id: "account", title: "Your account on this site" },
  { id: "later", title: "Later in the term" },
] as const;

export type HelpGroup = (typeof HELP_GROUPS)[number]["id"];

export interface HelpEntry {
  id: string;
  title: string;
  /** Short symptom line, shown under the title and used for filtering. */
  symptom: string;
  /** Which operating systems this applies to (empty = all). */
  os?: OS[];
  /** Which section of /help this appears under. The page renders one heading
   *  per group, in HELP_GROUPS order, and within a group entries keep their
   *  order here — so the FAQ can be scanned in the same order as the setup
   *  guide itself. Added 2026-08-17: 30 entries as one flat list meant a Mac
   *  student hunting "command not found" scrolled past Windows antivirus,
   *  WSL2, Postgres drivers and Claude Code to reach it. */
  group: HelpGroup;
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
    group: "account",
    title: "How your account works",
    symptom: "What's my access code, and where do I find it?",
    fix:
      `Your account has two parts, and the same email gave you both. Your HANDLE (like S-K4M7X2) is your name in this app — no real names are stored here, your work saves under it, and your instructor grades by it, so quote it whenever you email about the course. You can always see it: open the \"Logged in\" menu in the top bar, or look at the top of My page. Your ACCESS CODE is your password — 12 characters, from your USC email (subject "${CODE_EMAIL_SUBJECT}"). You sign in with the CODE only; the handle is not typed anywhere. Treat the code like any password: keep it to yourself, and don't share it. The app never shows your code on screen, so if you lose it, search that email — or ask your instructor to send it again.`,
  },
  {
    id: "pre-course-survey",
    group: "account",
    title: "The Pre-Course Survey",
    symptom: "What's the survey the setup guide mentions?",
    fix:
      "A USC Qualtrics form (~4 minutes), linked from the setup guide's \"Introduce yourself\" chapter near the end. It asks your preferred name, background, what you want from the course, your Python and AI-agent experience, and your GitHub username; your instructor reads the answers and forms project teams from them. Spell the GitHub username exactly as you created it (gh auth status prints it) — it's how you're invited to the course repos before they turn private after week 2 — and submit early so your access is ready.",
  },
  {
    id: "lost-access-code",
    group: "account",
    title: "I lost my access code",
    symptom: "Can't find your code to sign in.",
    fix:
      "Try these in order: " +
      LOST_CODE_STEPS.map((s, i) => `${i + 1}) ${s}`).join(" "),
  },
  {
    id: "command-not-found",
    group: "install",
    title: '"command not found" or "not recognized" right after installing',
    symptom: "A tool you just installed isn't recognized.",
    fix:
      "Close the terminal window completely and open a brand-new one, then try again. A terminal only learns about a tool if it was opened **after** the tool was installed — this one move fixes most of these.\n\nThree things that catch people out:\n\n- If your terminal is the one **inside VS Code**, quitting the terminal is not enough — quit VS Code itself and reopen it. It hands its own out-of-date list down to every terminal it opens.\n- On a Mac, if a tool is STILL missing after a fresh window, scroll back to the install output and look for **“Permission denied”** next to a file like ~/.zprofile or ~/.zshrc — the installer couldn't hook the tool up to your shell. Run the first line below to hand those files back to you (it asks for your Mac password; a “No such file” complaint about one of the two is fine), then run the install command again and open a fresh terminal.\n- On a Mac or Linux, if `uv` specifically is still missing after reopening, the second line loads it into the window you already have.",
    commands: ["sudo chown $(whoami) ~/.zprofile ~/.zshrc", "source $HOME/.local/bin/env"],
    fixAfter:
      "Then check with the tool's own version command — `uv --version`, `gh --version`, `codex --version`. A version number means you're set.",
  },
  {
    // Rewritten 2026-08-17. The symptom line said "Typing code . does nothing",
    // but nobody arrives here from typing `code .` — they arrive from a FAIL
    // line in the setup check, and could not tell the two were the same thing.
    // Note the pathway itself does NOT need this: the Homebrew cask carries a
    // `binary` stanza, so `brew install --cask visual-studio-code` puts `code`
    // on PATH by itself. This is for students who installed VS Code some other
    // way, or whose brew install skipped because the app was already there.
    id: "code-command",
    group: "install",
    title: "Mac: the setup check says FAIL for the “code” command",
    symptom:
      "check_setup.sh shows FAIL for VS Code's code command, or typing code . in the Terminal does nothing.",
    os: ["mac"],
    fix:
      "This happens when VS Code was installed some other way than the guide's `brew` command — usually because you already had it, which makes `brew` skip it. You can switch the command on from inside VS Code, once:\n\n1. Open VS Code.\n2. Press Cmd + Shift + P.\n3. Type shell command and pick “Shell Command: Install 'code' command in PATH”.\n4. Press Enter. It may ask for your Mac password.\n\nThen close the Terminal completely, open a new one, and check:",
    commands: ["code --version", "cd ~/dso576/00-setup\nbash check_setup.sh"],
    fixAfter:
      "A version number means it worked, and that line of the check now says PASS. Nothing else in the course depends on this one — if it will not cooperate, everything else still works and you can open folders from VS Code's File menu instead.",
  },
  {
    id: "check-fails",
    group: "python",
    title: "Some lines of the setup check say FAIL",
    symptom: "bash check_setup.sh prints FAIL lines instead of ALL CHECKS PASSED.",
    fix:
      "A FAIL on the first run is normal, and each line names what to redo. Work down this list, re-running the check after each one:\n\n1. Close the terminal window completely, open a new one, and run the check again. Tools are only recognized in a window opened after they were installed — this alone clears most FAILs.\n\n2. If Python or any library still fails, run uv sync in the 00-setup folder first.\n\n3. If one single tool still fails, go back to the chapter that installed it and run that one command again. For the “VS Code code command” line on a Mac, see “Mac: the setup check says FAIL for the code command”.\n\nThe check only looks at your computer — it changes nothing, so run it as often as you like.",
    commands: ["cd ~/dso576/00-setup", "uv sync", "bash check_setup.sh"],
    fixAfter:
      "Still one FAIL after a fresh window and a uv sync? Screenshot the whole check — all of it, PASS lines included — and email it to your instructor. That one picture is usually enough to tell them what is wrong.",
  },
  {
    // 2026-08-18, first week of student email: a Windows student with WSL
    // installed ran `bash check_setup.sh` in PowerShell and got 14 of 16 FAILs
    // on a good install. With WSL present, `bash` in PowerShell resolves to
    // WSL's Linux bash, NOT Git Bash — a separate machine with its own PATH,
    // where nothing installed on Windows exists. The guide had promised that
    // running it in the wrong terminal announces itself as "bash is not
    // recognized"; with WSL installed it announces nothing at all, so the
    // student has no signal and every arrow points at their install.
    id: "windows-wsl-bash",
    group: "python",
    title: "Windows: the setup check FAILs almost everything",
    symptom:
      "Nearly every line says FAIL — including tools you just installed, and after a uv sync that worked.",
    os: ["windows"],
    fix:
      "Your install is probably fine. This is the script running on the **wrong machine**.\n\nIf you have WSL (Windows Subsystem for Linux) on your laptop, typing `bash` in PowerShell hands the script to Linux instead of to Git Bash. Linux is a separate world with its own copy of everything, so none of the tools you installed on Windows exist there — and nearly every line fails.\n\nTwo tells in your own output: the git line shows a version like 2.34.1 (that is Linux's git, not the Windows one), and the VS Code line says \u201cUpdating VS Code Server\u201d instead of a version number.\n\nThe fix is to call Git Bash by name. In PowerShell, in your 00-setup folder:",
    commands: ['& "C:\\Program Files\\Git\\bin\\bash.exe" check_setup.sh'],
    fixAfter:
      "Prefer not to paste that every time? In File Explorer, open your 00-setup folder, right-click on empty space and choose \u201cOpen Git Bash here\u201d (Windows 11 may hide it under \u201cShow more options\u201d), then run `bash check_setup.sh` in the window that opens. If you get a syntax error instead of PASS/FAIL lines, see \u201cWindows: the setup check fails with a syntax error\u201d below.\n\nAnd for the rest of the course: Git Bash is only for `.sh` scripts like this one, which are rare. Everything else \u2014 `codex`, `uv`, `git` \u2014 runs in **PowerShell** or **Command Prompt**, whichever you prefer; PowerShell is simply what VS Code opens by default. There is no need to install anything inside WSL.",
  },
  {
    // Scoped to this term. The root cause is fixed (00-setup now ships a
    // .gitattributes pinning *.sh to LF), but adding that file does not
    // rewrite a working tree that already exists — students who cloned before
    // 2026-08-17 keep a CRLF copy, and any other repo without the attribute
    // reproduces it exactly.
    id: "check-syntax-error",
    group: "python",
    title: "Windows: the setup check fails with a syntax error",
    symptom: "Git Bash prints “syntax error near unexpected token” instead of PASS and FAIL lines.",
    os: ["windows"],
    fix:
      "Nothing is wrong with your install — the file itself needs one cleanup line first. In Git Bash, paste these three, one at a time:",
    commands: ["cd ~/dso576/00-setup", "sed -i 's/\\r$//' check_setup.sh", "bash check_setup.sh"],
    fixAfter:
      "The middle line prints nothing at all — that is it working, and you only need it once. If a repo you clone later ever gives the same error on a script, run that same middle line on that file.",
  },
  {
    id: "streamlit-email-prompt",
    group: "python",
    title: "Streamlit asks for an email and then seems stuck",
    symptom: "uv run streamlit hello prints “Welcome to Streamlit!” and stops at “Email:”.",
    fix:
      "It is waiting for you, not stuck. The first time Streamlit ever runs on a computer it offers to email you news, and the answer is optional. Leave the line blank and press Enter. The demo app then opens in your browser, and you will never be asked again on this machine.",
    fixAfter:
      "Once you have seen the demo, click the terminal and press Ctrl+C to stop it and get your prompt back.",
  },
  {
    id: "winget-not-found",
    group: "install",
    title: "Windows: “winget is not recognized”",
    symptom: "PowerShell doesn't know the winget command, so nothing installs.",
    os: ["windows"],
    fix:
      "winget comes from a Windows app called App Installer. Windows 11 has it built in; some Windows 10 laptops don't, or have an old copy. Open the Microsoft Store, search for App Installer, and click Get (or Update if it offers one). Then close PowerShell, open a new window, and check:",
    commands: ["winget --version"],
    fixAfter:
      "A version number means you are set — go back and paste the install block. If winget still isn't found, install the three tools by hand instead, taking the default options in each installer: https://code.visualstudio.com/download, https://git-scm.com/download/win, and https://cli.github.com. If winget ever asks “Do you agree to all the source agreements terms?”, type Y and press Enter — that is a one-time question, not an error.",
  },
  {
    id: "xcode-clt-unavailable",
    group: "install",
    title: "Mac: xcode-select --install says the software isn't available",
    symptom: "“Can't install the software because it is not currently available from the Software Update server.”",
    os: ["mac"],
    fix:
      "You can move on. The Homebrew step just below installs these same tools for you, so this does not block your setup — do the Homebrew step next, then come back and check with the command below.\n\nIf you would rather fix it directly: open System Settings → General → Software Update, install anything it offers, and try again. Or download “Command Line Tools for Xcode” from https://developer.apple.com/download (free, sign in with an Apple ID) and run the installer.",
    commands: ["xcode-select -p"],
    fixAfter:
      "A path like /Library/Developer/CommandLineTools means the tools are there and you are fine.",
  },
  {
    id: "github-2fa",
    group: "github",
    title: "GitHub is asking me to set up two-factor authentication",
    symptom: "A banner or a countdown on GitHub asks for a second way to sign in.",
    fix:
      "Do it now rather than later. GitHub gives you a limited window, and when it runs out you cannot use https://github.com at all until it is on — which would stop you cloning course repos.\n\n1. Install an authenticator app on your phone. Google Authenticator, Microsoft Authenticator, and 1Password all work.\n\n2. On github.com, click your picture (top right) → Settings → Password and authentication → Two-factor authentication.\n\n3. Choose the authenticator-app option, scan the square code with the app, and type the 6-digit number it shows.\n\nGitHub then shows a list of RECOVERY CODES. Save them somewhere you can reach without your phone — a note in your USC email to yourself is fine. They are the only way back into your account if you lose the phone.",
    fixAfter:
      "After this, gh auth login in the terminal works the same as before — you just type the 6-digit number from the app when it asks.",
  },
  {
    id: "gh-wrong-account",
    group: "github",
    title: "The terminal signed me in as the wrong GitHub account",
    symptom: "gh auth status shows an old account instead of your course one.",
    fix:
      "This happens when your browser was already signed in to another GitHub account when you clicked Authorize. Sign the terminal out and back in, and this time look at the top right of the GitHub page before you click Authorize — sign out there first if it is the wrong name.",
    commands: ["gh auth logout", "gh auth login", "gh auth status"],
    fixAfter:
      "gh auth status should print the username you put on the Pre-Course Survey. If the survey has the other one, submit the survey again with the right username and tell your instructor — that name is where your invitation to the course repos gets sent.",
  },
  {
    id: "uv-add-failed",
    group: "python",
    title: "A Python package failed to install",
    symptom: "uv sync or uv add showed an error.",
    fix: "It's safe to run again. Make sure you're inside the 00-setup folder — not ~/dso576 itself — then re-run uv sync. Most failures are a dropped download and fix themselves on a second try.",
    commands: ["cd ~/dso576/00-setup", "uv sync"],
  },
  {
    id: "wrong-python",
    group: "python",
    title: "The wrong Python is being used",
    symptom: "Imports fail even though packages are installed.",
    fix: "Always run Python through uv from inside the project folder: uv run python yourfile.py. This guarantees it uses the project's environment.",
    commands: ["uv run python yourfile.py"],
  },
  {
    id: "no-sudo",
    group: "install",
    title: "Don't use sudo with brew, uv, or the AI installers",
    symptom: "Permission errors on Mac/Linux.",
    os: ["mac", "linux"],
    fix: "Never put sudo in front of brew, uv, or the AI tool installers. If you did so by accident and now see permission errors, ask the instructor before continuing.",
  },
  {
    // The Linux VS Code step's fallback used to be prose inside `didntWork`,
    // so the command had no Copy button and "in your Downloads folder" was a
    // terminal concept the reader has not been given yet.
    id: "vscode-linux-deb",
    group: "install",
    title: "Linux: installing VS Code without snap",
    symptom: "sudo snap install --classic code fails, or your system has no snap.",
    os: ["linux"],
    fix:
      "Download the .deb package from https://code.visualstudio.com/Download (choose the .deb button), which lands in your Downloads folder. Then run these two, one at a time:",
    commands: ["cd ~/Downloads", "sudo apt install ./code_*.deb"],
    fixAfter:
      "The second line asks for your password. When it finishes, check with code --version — a version number means you're set, and you can carry on with the next step.",
  },
  {
    id: "gh-linux-source",
    group: "install",
    title: "Install gh on Linux from GitHub's official source",
    symptom: "apt gives an old gh, or it fails.",
    os: ["linux"],
    fix: "Use GitHub's official package source, then install:",
    commands: [
      "sudo mkdir -p -m 755 /etc/apt/keyrings",
      "wget -qO- https://cli.github.com/packages/githubcli-archive-keyring.gpg | sudo tee /etc/apt/keyrings/githubcli-archive-keyring.gpg > /dev/null",
      "sudo chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg",
      'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" | sudo tee /etc/apt/sources.list.d/github-cli.list > /dev/null',
      "sudo apt update && sudo apt install -y gh",
    ],
  },
  {
    id: "education-pending",
    group: "github",
    title: "GitHub Education is still pending or was denied",
    symptom: "Your GitHub Education application is pending, or was denied.",
    fix:
      "Almost always this is about WHERE YOU WERE, not your documents — GitHub checks your location through your browser's location pop-up.\n\n1. **Apply from campus**, allow the location pop-up when the browser asks (re-enable it for github.com if you blocked it before), and turn any **VPN off**. The VPN part is the reverse of most USC systems, where the VPN is what gets you in.\n\n2. **Add and verify your @usc.edu address on your GitHub account first** — under Settings → Emails, then click the link GitHub sends you. GitHub says that if the application asks for an academic email, you must have one verified before you apply.\n\n3. **If it asks for a document**, GitHub accepts a school ID showing a CURRENT ENROLLMENT DATE, a class schedule, a transcript, or an enrollment letter. What has worked for this class: the **enrollment letter**, international students included; if that gets rejected, international students have succeeded with the **I-20**. (Most ID cards carry no enrollment date, and the date is the part they check.)\n\n4. **You can reapply** once you have fixed whatever was wrong. If you are stuck, GitHub has a contact form for Education problems at https://support.github.com/contact/education.\n\nOnce you ARE approved, note that approval and switching Copilot on are separate steps: go to https://github.com/settings/education/benefits and activate it. If only paid options appear there, GitHub's own instruction is to wait a few days and try again — do not buy anything.\n\nEither way, your GitHub ACCOUNT itself needs no approval — the Pre-Course Survey and every repo step in the course use the plain account, which already works. GitHub Education only adds Copilot extras, chiefly the unlimited inline completion; class runs primarily on Codex, which does not use GitHub Education at all.\n\nSo none of this blocks the course — it is genuinely fine to shelve it and try again later in the term. Copilot has a free tier that works meanwhile, and Codex comes with even a free personal ChatGPT account — the first few weeks use little enough that that alone carries you, and the $100 credits (if you can claim them) are the bigger win of the two offers anyway."
  },
  {
    id: "credits-wrong-account",
    group: "later",
    title: "I claimed the $100 Codex credits on the wrong account",
    symptom:
      "Ran the student verification while signed in to the USC Edu account (or any account that isn't the personal one), and the credits are not usable.",
    fix:
      "Be aware this may not be recoverable. The credits are granted only on \"a ChatGPT Free, Go, Plus, or Pro plan\", which a USC ChatGPT Edu account is not — so they could never have landed there. The check is also one-shot: it runs through SheerID against you personally rather than your email, and OpenAI's terms say they \"aren't able to reset the SheerID verification process or transfer your eligibility to a different account\" — so a second attempt from another account usually returns \"Verification Limit Exceeded\". OpenAI's own instruction is that if you verified with the wrong email or account, you have to carry on using the account you verified with in order to claim the credits. So it is worth contacting support to find out WHICH account holds it — ask for that, not for a transfer. If it cannot be reset, nothing about the COURSE is broken — your USC ChatGPT Edu account is the Codex access we actually use in class, and the $100 was only the backup for when its limits run out. If you exhaust the Edu limits later, the fallback is a $20/month ChatGPT plan, which careful usage often makes unnecessary.",
  },
  {
    // 2026-08-18 (first setup orientation, Peng): USC has NOT enabled
    // ChatGPT Edu for most NEW students yet — the exception is
    // progressive-degree students who were USC undergrads last year, whose
    // accounts already exist. Only the university can switch an account on.
    // The tell comes from the sign-in flow itself: an enabled account routes
    // the USC email to USC's single sign-on, while an un-enabled one treats
    // it as a brand-new address and offers to CREATE an account, starting
    // with an emailed verification code. A student who continues past that
    // prompt ends up with an ordinary personal account sitting on their USC
    // email — not the Edu account — so the instruction is a hard stop
    // ("if they see the verification code, stop. don't create the account.
    // wait for USC to do it.").
    id: "chatgpt-edu-not-enabled",
    group: "install",
    title: "ChatGPT asks for a verification code instead of the USC sign-in",
    symptom:
      "You enter your USC email to sign in to ChatGPT and it asks for an emailed verification code, not the USC login page.",
    fix:
      `**Stop at that screen — don't enter the code, and don't create an account.** That prompt means your USC ChatGPT Edu account hasn't been switched on yet. Only USC can switch it on, and it hasn't reached most new students yet. (One exception: if you were a USC undergrad last year and are continuing as a progressive-degree student, yours usually already works.)\n\nThe tell, so you can re-check any time: go to https://chatgpt.com, choose log in, and enter your USC email.\n\n- **Sent to the USC sign-in page** (the same login as MyUSC) — your Edu account is on. Sign in and carry on.\n- **Asked for an emailed verification code** — not on yet. ChatGPT doesn't recognize your USC email, so it is offering to create a brand-new account on it. That would be an ordinary personal account, not the Edu one USC gives you — close the page and wait instead.\n\nNothing on your laptop is wrong, and there is no ticket to file — USC is enabling new students' accounts, so check again in a few days. **In the meantime, sign Codex in with your personal ChatGPT account instead** — the non-USC one from the free-benefits chapter; the Free plan works, and the $100 student credits land there if you claimed them. Once the USC account is on, make it your first choice — and keep the personal one, with its credits, as backup; over the semester you'll switch between them as limits run out.\n\nNot sure which account you're in? A personal account shows its plan — Free, Go, Plus — under Settings on https://chatgpt.com; the USC Edu account is the one whose sign-in goes through the USC page.\n\n**Already created an account on your USC email before reading this?** Sign out of it and use a personal account for now — but do NOT delete it. Deleting a ChatGPT account is permanent; a Free account, left alone, can be transferred to Edu when USC switches your email on.\n\n**Already deleted it?** Email your instructor — the simplest way is to reply to the “${CODE_EMAIL_SUBJECT}” email that brought your access code — and they will contact USC ITS on your behalf. Fair warning: getting it back can take a month or so, so carry on with your personal account (and the $100 credits, if you claimed them) in the meantime.`,
    fixAfter:
      "Copilot in VS Code is unaffected by all of this — it signs in with GitHub, not ChatGPT. And if the USC sign-in page DOES work but Codex itself is missing once you're in, that's a different, smaller problem — see “Codex isn't available on my USC ChatGPT account yet” just below.",
  },
  {
    // USC ITS enables Codex and Thinking Mode per request, not by default
    // (itservices.usc.edu/ai/chatgpt-edu-at-usc: "Access to advanced features
    // such as Codex & Thinking Mode can be provided by logging a ServiceNow
    // ticket. Department approval is required."). Peng filed that request for
    // incoming MSBA students citing DSO-576, so it is coming — but ITS gives
    // no timeline, and a student who hits this must not conclude their laptop
    // is broken, and must not file a duplicate ticket.
    id: "codex-edu-not-enabled",
    group: "install",
    title: "Codex isn't available on my USC ChatGPT account yet",
    symptom:
      "You sign in to ChatGPT with your USC login, but Codex isn't there or won't run.",
    fix:
      "Nothing is wrong with your laptop, and this is not something you can fix yourself — so don't spend the evening on it.\n\nOne check first: if entering your USC email asks for an emailed **verification code** instead of sending you to the USC sign-in page, your Edu account itself isn't on yet — that's the bigger version of this, covered in “ChatGPT asks for a verification code instead of the USC sign-in” just above. Don't create an account there; the rest of this answer assumes the USC sign-in works.\n\nUSC gives every student a ChatGPT Edu account, but two features are switched off in it by default: **Codex** and **Thinking mode**. USC ITS turns them on by request, and your instructor has already put that request in for this course, for incoming MSBA students. ITS gives no estimate for how long they take to work through it, so it may simply not have reached you yet.\n\n**How to tell where you stand.** ITS switches the two on together, so Thinking mode is a reliable stand-in for Codex. Open https://chatgpt.com in your browser, sign in with your USC login, and see whether you can choose **Thinking** mode:\n\n- **No Thinking mode either** — your account has not been enabled yet. Nothing to do but wait; check again in a few days.\n- **Thinking mode is there but Codex still will not work** — that is a different problem, and worth saying so when you email, because it is not the ITS request.\n\nEither way: **tell your instructor**, and carry on with the rest of setup. Please don't open your own ITS ticket — a second request doesn't make the first one faster, and if you are not an incoming MSBA student your instructor needs to know so they can add you.",
    fixAfter:
      "You are not stuck in the meantime. Copilot in VS Code works independently of all this, and if you claimed the $100 Codex credits you can sign Codex in with that personal ChatGPT account instead. (USC documents the feature request itself at https://itservices.usc.edu/ai/chatgpt-edu-at-usc — for reference, not something you need to act on.)",
  },
  {
    // The setup step "Codex comes two ways" points here for the longer
    // when-to-use-which. Same Codex, same account, two doorways (2026-08-18).
    id: "codex-panel-vs-cli",
    group: "install",
    title: "Codex twice over: the VS Code panel vs the terminal",
    symptom: "Two Codexes? Which one do I use, and how do I open each?",
    fix:
      "They are the same Codex on the same account \u2014 two doorways.\n\n**The panel** is the Codex icon in VS Code's left strip: a chat pane beside your code. Reach for it for quick questions and small, targeted edits while you read.\n\n**The terminal version** is what you get by typing codex in a terminal: the full coding agent. It reads your whole project, runs commands, and carries multi-step work through on its own \u2014 it is the version we drive in class.\n\nThe class layout, once:\n\n1. In VS Code: **Terminal \u2192 New Terminal** (or Ctrl + `, the key above Tab \u2014 on a Mac that is the Control key, not Command).\n2. Drag the Terminal tab to the right half of the window until it docks there \u2014 code left, Codex right. (Menu route: View \u2192 Appearance \u2192 Panel Position \u2192 Right.)\n3. Type the command below and press Enter. If it asks, sign in with ChatGPT using the **same account as the panel**.",
    commands: ["codex"],
    fixAfter:
      "Both doorways draw on the same account's usage. If one asks you to sign in even though the other already is, that is normal \u2014 sign in again with the same account.",
  },
  {
    id: "codex-limits",
    group: "later",
    title: "Codex says I've hit my usage limit",
    symptom: "Codex stops working / reports the usage limit is reached.",
    fix: "Sign Codex out and back in with your other ChatGPT account — over the semester you'll bounce between the personal one (with the $100 student credits if you claimed them) and the USC Edu one, depending on which has usage left, and limits reset over time. If every account is dry, upgrading the personal one to the $20/month plan covers the rest of the semester — but careful usage (manage context, don't use heavyweight models for simple tasks) often makes that unnecessary.",
  },
  {
    // Rewritten 2026-08-18 after the first orientation: the two-step
    // download-and-inspect route did nothing in the field — every student
    // who got past this did it by switching the blocker off. So that is THE
    // instruction now, and Codex itself is the guide for HOW: once it is on
    // the machine it can identify whichever antivirus/firewall is installed
    // and give per-product steps, which no static help page can.
    id: "antivirus-blocks-installer",
    group: "install",
    title: "Windows: “This script contains malicious content”",
    symptom:
      "McAfee or Defender blocks the Codex or uv install line (the error ends ScriptContainedMaliciousContent).",
    os: ["windows"],
    fix:
      "It is a false positive on the SHAPE of the command, not on the file. `irm ... | iex` downloads a script and runs it without saving it — which is also what real malware does, so antivirus blocks the pattern whatever the source.\n\n**The fix: temporarily turn off whatever is doing the blocking, install, then turn it back on.** In McAfee it is called Real-Time Scanning; in Windows Security, Real-time protection; on some laptops the firewall needs pausing too. Then run the SAME install line from the setup page again — it only takes a minute or two — and switch everything back ON as soon as it finishes.\n\nNot sure what antivirus you have, or where its off switch is? Codex is the best guide: if the Codex install went through (or once it does), run the line below in PowerShell, and it will work out what is on your machine and walk you through switching it off and back on, step by step:",
    commands: [
      'codex "Figure out which antivirus or firewall on this PC is blocking installer scripts, and walk me through turning it off temporarily and back on again afterwards."',
    ],
    fixAfter:
      "Once an install finally succeeds, **close this PowerShell window and open a new one** before you check with `codex --version` (or `uv --version`) — the installer updates PATH only for windows opened afterwards, so the same window says “not recognized” even when it worked.\n\nStill blocked with everything switched off? That usually means an IT department manages the laptop — see “My laptop is school-managed/locked and the install steps fail” below.",
  },
  {
    id: "windows-bash-not-recognized",
    group: "python",
    title: "Windows: \u201cbash is not recognized\u201d when running check_setup.sh",
    symptom:
      "`bash check_setup.sh` fails in PowerShell with CommandNotFoundException.",
    os: ["windows"],
    fix:
      "`bash` comes from Git for Windows and is not on PowerShell's PATH by default. Run the check in Git Bash instead: press the Windows key, type \u201cGit Bash\u201d, open it, then `cd ~/dso576/00-setup` and `bash check_setup.sh`. (Everything else in setup is fine to do in PowerShell \u2014 only this script needs Git Bash.) If a terminal inside VS Code or another app cannot find a tool you just installed, close that whole app and reopen it: it is holding the PATH from before the install.",
  },
  {
    id: "windows-cli-odd",
    group: "install",
    title: "Windows: Codex starts but behaves strangely",
    symptom: "codex runs but misbehaves — garbled display, hangs, or errors that make no sense.",
    os: ["windows"],
    fix:
      "Try these in order:\n\n1. Check you are on the current version, and run it from **Windows Terminal** or PowerShell rather than a terminal embedded in another app.\n2. Reinstall it with the same line from the setup guide — it replaces the old copy.\n3. Only if it still misbehaves, ask your instructor about WSL2 (Windows Subsystem for Linux), where you would follow the Linux steps instead. That is a bigger change than it sounds, so do not start there.",
    commands: ["codex --version"],
  },
  {
    id: "locked-laptop",
    group: "install",
    title: "My laptop is school-managed/locked and the install steps fail",
    symptom: "Admin/password steps are blocked.",
    fix:
      "If you can't install software (no admin rights), contact the Marshall HelpDesk to unlock it, borrow a loaner, or ask the instructor about a cloud option (GitHub Codespaces) so you can still do the work in a browser.\n\nOn Windows there is a second version of this that looks different: a managed laptop can be set to refuse to run installer scripts at all, so every install line fails with “running scripts is disabled on this system” no matter how often you retry. Run this in PowerShell to find out:",
    commands: ["Get-ExecutionPolicy -List"],
    fixAfter:
      "If the MachinePolicy or UserPolicy row says anything other than Undefined, that is your IT department, and you cannot change it yourself — take that screenshot to the Marshall HelpDesk. Everything else in the setup guide works normally once they lift it.",
  },
  {
    id: "wifi-proxy",
    group: "install",
    title: "An install stalls, times out, or fails on a certificate",
    symptom:
      "curl or an installer hangs, or the error mentions SSL certificate problem, certificate signed by unknown authority, or TLS handshake timeout.",
    fix:
      "A campus, work, or hotel network is inspecting the connection, which installers refuse to trust. Do not turn certificate checking off — switch networks instead.\n\n1. Turn on your phone's hotspot and connect the laptop to it.\n2. Run the same step again. Installs are safe to re-run.\n3. Once it succeeds you can go back to the normal network.\n\nIf you are on the USC VPN, try it off — and if you are applying for GitHub Education, it must be off anyway.",
    fixAfter:
      "Still failing on a hotspot? That is worth escalating: screenshot the full error and email your instructor, or call the Marshall HelpDesk — a locked-down laptop can block installers the same way.",
  },
  {
    id: "psycopg2",
    group: "later",
    title: "Database error: a PostgreSQL connection fails on psycopg2",
    symptom: "Connecting to PostgreSQL from Python fails with an error naming psycopg2.",
    fix: "The course uses the newer psycopg (version 3). In your connection string, use postgresql+psycopg:// instead of a bare postgresql://. The bare form makes the tool look for the old psycopg2 driver and fail.",
    commands: ['create_engine("postgresql+psycopg://user:password@host:5432/dbname")'],
  },
  {
    id: "no-org-invite",
    group: "github",
    title: "I never got my invitation to the course GitHub organization",
    symptom: "No email about the course GitHub org (private-repo weeks).",
    fix: "First submit the Pre-Course Survey (that's how the invite is sent — it carries your GitHub username) if you haven't. Then check your USC email inbox and spam, and look at https://github.com/notifications while signed in to GitHub — pending invitations show up there even if the email got lost. Still nothing? Email your instructor your exact GitHub username.",
  },
  {
    id: "access-code-rejected",
    group: "account",
    title: "My access code doesn't work",
    symptom: "Signing in with your code fails.",
    fix: `Codes aren't case-sensitive, so capitalization isn't the problem — but codes never contain 0, O, 1, I, L or U, so re-check for a misread. Your code is 12 characters and comes from your USC email (subject "${CODE_EMAIL_SUBJECT}") — make sure you're entering that, not something shorter. Paste only the 12-character code itself, not the rest of the line from the email. Still stuck? See "I lost my access code" above.`,
  },
  {
    id: "repo-link-404",
    group: "github",
    title: "My course repo link shows a 404 page",
    symptom: "GitHub says the repository doesn't exist.",
    fix: "After week 2 the course repos are private, and GitHub shows 404 until you accept your invitation to the course organization. Check your USC email and https://github.com/notifications and accept it, make sure you're signed in to the right GitHub account, then open the link again. Still stuck? Email your instructor.",
  },
];
