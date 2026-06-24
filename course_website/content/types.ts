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
  /** Marks an important reassurance/callout (rendered as a colored box). */
  note?: string;
}

export interface Stage {
  /** Stable id used in the URL hash and progress storage. */
  id: string;
  /** Display number: 0..6, or a string for extras. */
  num: number | string;
  title: string;
  /** One-line plain intro for the chapter. */
  intro?: string;
  /** If true, an experienced student can skip the whole chapter. */
  skippable?: boolean;
  /** If true, this chapter is optional / "later in the course". */
  optional?: boolean;
  steps: Step[];
}
