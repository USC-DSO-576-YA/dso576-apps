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
  /** "What you should see" — expected output, collapsed by default. */
  whatYouSee?: string;
  /** "Why / explain this" — detail, open when "Show detailed help" is on. */
  explain?: string;
  /** "It didn't work?" — the common fix for this step, collapsed by default. */
  didntWork?: string;
  /** Optional external link shown as a button (e.g. github.com/signup). */
  link?: { href: string; text: string };
  /** A genuine warning/callout (rendered as a quiet cardinal-bordered note). */
  note?: string;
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
  /** If true, an experienced student can skip the whole chapter. */
  skippable?: boolean;
  /** If true, this chapter is optional / "later in the course". */
  optional?: boolean;
  /** Whole chapter only shown in the Guided (true-beginner) flow. */
  beginnerOnly?: boolean;
  steps: Step[];
}
