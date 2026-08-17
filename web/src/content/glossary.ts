// Plain-language definitions. Surfaced on the /glossary page.

import { CODE_EMAIL_SUBJECT } from "./site";

export interface Term {
  term: string;
  def: string;
}

export const GLOSSARY: Term[] = [
  { term: "Handle", def: "A pseudonym (like S-K4M7X2) that stands in for your name inside the course app — no real names are stored. It came in the same email as your access code, and you can see it any time in the \"Logged in\" menu or at the top of My page. Your instructor grades by it, so quote it when you email about the course. You never type it to sign in — that's the code." },
  { term: "Access code", def: `Your password for the course app — 12 characters, delivered to your USC email (subject "${CODE_EMAIL_SUBJECT}"). It's the only thing you type to sign in (not your handle). The app never displays it; keep it to yourself, and if you lose it, search that email — or ask your instructor to send it again.` },
  { term: "Terminal", def: "A window where you type commands instead of clicking. On Windows it's called PowerShell." },
  { term: "Command line / CLI", def: "Another name for working in the terminal by typing commands." },
  { term: "Command", def: "A single line of text you paste and run in the terminal." },
  { term: "Prompt", def: "The short text with a blinking cursor in the terminal. When it comes back, the last command finished." },
  { term: "Admin / sudo password", def: "Your computer's login password, used only when installing system software. Nothing shows as you type it — that's normal." },
  { term: "Repository (repo)", def: "A folder of project files tracked by GitHub. You 'clone' it to download a copy." },
  { term: "Clone", def: "Download a copy of a GitHub repository onto your computer." },
  { term: "GitHub", def: "A website that stores code online and tracks changes. Your account is free." },
  { term: "GitHub Education", def: "A free student program that makes GitHub Copilot's in-editor completions free for you." },
  { term: "Codex", def: "OpenAI's coding agent — the main AI tool we use in class, via your USC ChatGPT Edu account." },
  { term: "Codex student credits", def: "$100 of free Codex use from OpenAI, claimed on a personal (non-USC) ChatGPT account. Your backup once the Edu account's limits run out." },
  { term: "VS Code", def: "The editor (program) where you write and run your code." },
  { term: "Extension", def: "An add-on for VS Code that adds a feature, like Python support or an AI assistant." },
  { term: "Publisher", def: "Who made a VS Code extension. Always match the official publisher (Microsoft, GitHub, OpenAI) to avoid copycats." },
  { term: "uv", def: "A tool that installs and manages Python and your project's packages for you." },
  { term: "Package", def: "A reusable piece of Python code (like pandas) that your project installs and uses." },
  { term: "Homebrew (brew)", def: "The standard tool for installing software on a Mac." },
  { term: "winget", def: "Windows' built-in tool for installing software from the command line." },
  { term: "curl", def: "A command that downloads something from the internet. It's how several tools are installed." },
  { term: "PATH", def: "The list of places your computer looks for installed tools. Reopening the terminal refreshes it." },
  { term: "Device code / one-time code", def: "A short code the terminal shows during sign-in. You paste it into your browser to prove it's you." },
  { term: "Streamlit", def: "A Python tool that turns a script into an interactive web app in your browser." },
];
