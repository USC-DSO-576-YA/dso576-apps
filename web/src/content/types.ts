// Content types for the guided setup pathway.

export interface Command {
  /** The exact text that gets copied. May contain multiple lines. */
  code: string;
  /** Optional short caption shown above the command block. */
  caption?: string;
}

export interface Step {
  id: string;
  /** Plain-language goal of this step (the card headline). */
  title: string;
  /** Short plain-language lead. Kept to a sentence or two. */
  body?: string;
  /** A one-line WHY/WHAT that always survives condensed ("Show all commands")
   *  mode. Expert mode drops `body` for command/widget steps, so this is how a
   *  step stays self-contained there — it renders in place of the dropped body.
   *  Walk mode shows the fuller `body`, so `why` is expert-only (no redundancy). */
  why?: string;
  /** A short scannable list rendered as bullets (e.g. the VS Code extensions).
   *  Shown in BOTH modes. */
  list?: string[];
  /** Zero or more copyable command blocks (already resolved for the chosen OS). */
  commands?: Command[];
  /** "What you should see" — expected output. ALWAYS VISIBLE: it renders as a
   *  plain paragraph prefixed "You'll see:", in both modes. So it is the right
   *  home for anything a student needs while staring at their terminal — and
   *  the wrong home for an instruction, which belongs in `body` above the
   *  command, not in the slot describing the result. */
  whatYouSee?: string;
  /** "Why / explain this" — detail, open when "Show detailed help" is on. */
  explain?: string;
  /** "It didn't work?" — the common fix for this step. Renders in BOTH modes,
   *  collapsed behind a "Didn't work?" summary the student has to open. */
  didntWork?: string;
  /** Optional external link shown as a button (e.g. github.com/signup). */
  link?: { href: string; text: string };
  /** Deep link to ONE /help FAQ answer, rendered as a quiet inline line and
   *  opening that entry already expanded and scrolled to. Use it to keep a
   *  long troubleshooting answer OFF the setup page while still putting it one
   *  click away at the exact step where the problem happens. `id` must match a
   *  HelpEntry id in content/help.ts, and that entry must not be scoped to a
   *  DIFFERENT os — both asserted by stages.test.ts ("help links point
   *  somewhere real, and somewhere right for this OS"). Set it per-OS in
   *  getStages when the answer only applies to one platform. */
  helpLink?: { id: string; text: string };
  /** A genuine warning/callout (rendered as a quiet cardinal-bordered note). */
  note?: string;
  /** LOUD callout for the few places where a mistake is expensive and
   *  irreversible — losing the $100 credits, say. Rendered with a warning
   *  colour, an icon and a headline, so it reads differently from `note`.
   *  Keep the body to a couple of sentences: a warning nobody reads is worse
   *  than no warning, because it costs the reader's attention as well. */
  warning?: { title: string; body: string };
  /** Only shown in the Guided (true-beginner) flow; hidden in Quick. */
  beginnerOnly?: boolean;
  /** A must-do action. In walk-through mode these get a checkbox and count
   *  toward the progress bar, so students don't skip them. Reading/explainer
   *  steps leave this false to avoid checkbox clutter. */
  essential?: boolean;
  /** Renders an interactive widget inside the step (e.g. the account-link +
   *  repo-provisioning form). The rest of the step fields still render around it. */
  widget?: "account";
}

export interface Stage {
  /** Stable id used in the URL hash and progress storage. */
  id: string;
  /** Display number: 1..9 for the required pathway, or a string for extras. */
  num: number | string;
  title: string;
  /** One-line plain intro for the chapter. */
  intro?: string;
  /** If true, this chapter is optional / "later in the course". */
  optional?: boolean;
  /** Whole chapter only shown in the Guided (true-beginner) flow. */
  beginnerOnly?: boolean;
  steps: Step[];
}
