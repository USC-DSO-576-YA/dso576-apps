import { Fragment, type ReactNode } from "react";

// Tiny prose renderer for the setup pathway and the help FAQ.
//
// Those bodies are authored in content/stages.ts and content/help.ts as plain
// strings, and they were rendered with {text} — so `**bold**` and `backticks`
// showed up literally and blank lines collapsed into a wall. This turns the
// small amount of markup we actually author into real elements.
//
// Deliberately NOT a markdown library: this content is ours, the vocabulary is
// four constructs, and everything is built as React nodes (never
// dangerouslySetInnerHTML), so authored text can never inject markup.
//
// Supported:  **bold**   `code`   [text](url)   bare https:// URLs
//             blank line = paragraph, "- " bullets and "1. " numbered lists
//
// LINKS (2026-08-18, Peng: "that url should be a link, as with all url's").
// Before this, a URL written in a `fix` or a `note` rendered as dead text and
// the reader had to retype it — the same complaint the `commands` field exists
// to answer. Two forms are supported:
//   [GitHub's education docs](https://docs.github.com/…)  — when you want
//        different link text
//   https://itservices.usc.edu/ai/chatgpt-edu-at-usc      — bare, autolinked
// A bare URL must carry its scheme. Autolinking scheme-less domains is not
// worth it here: this content is full of filenames like `check_setup.sh`,
// `hello.py` and `install.sh`, and .sh and .py are both real TLDs — so a
// domain-shaped matcher turns half the guide's filenames into broken links.
// Write the scheme, or use the [text](url) form.
//
// Order matters in the alternation below: `code` is matched before links, so a
// URL inside backticks stays literal text rather than becoming a link.

const MD_LINK = /\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)/;
// Trailing punctuation is excluded from the match so "see https://x.com/y."
// does not swallow the full stop into the href.
const BARE_URL = /https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"]/;
const INLINE = new RegExp(
  `(\\*\\*[^*]+\\*\\*|\`[^\`]+\`|${MD_LINK.source}|${BARE_URL.source})`,
  "g"
);

/** An external link: new tab, and never able to reach back into this page. */
function Anchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** Split one line into bold/code/link/plain React nodes. */
export function inlineNodes(text: string): ReactNode[] {
  return text.split(INLINE).filter(Boolean).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      // Recurse, so a link inside bold is still a link. The bold run is
      // matched as ONE part by the alternation above, so without this a URL
      // written inside `**…**` rendered as literal text — which is exactly
      // what shipped on the "Claim the $100" step. Recursion terminates
      // because the bold body cannot itself contain `**`.
      return <strong key={i}>{inlineNodes(part.slice(2, -2))}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={i}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("[")) {
      const split = part.indexOf("](");
      if (split > 0) {
        return (
          <Anchor key={i} href={part.slice(split + 2, -1)}>
            {part.slice(1, split)}
          </Anchor>
        );
      }
    }
    if (part.startsWith("http://") || part.startsWith("https://")) {
      // Show the address without the scheme — "itservices.usc.edu/ai/…" reads
      // as a place, "https://itservices.usc.edu/ai/…" reads as a string.
      return (
        <Anchor key={i} href={part}>
          {part.replace(/^https?:\/\//, "")}
        </Anchor>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

const BULLET = /^\s*[-*]\s+/;
const NUMBERED = /^\s*\d+\.\s+/;

/** One block: a list if every line is a list item, else a paragraph. */
function Block({ lines }: { lines: string[] }) {
  const allBullets = lines.every((l) => BULLET.test(l));
  const allNumbered = lines.every((l) => NUMBERED.test(l));

  if (allBullets || allNumbered) {
    const items = lines.map((l) => l.replace(allBullets ? BULLET : NUMBERED, ""));
    const List = allNumbered ? "ol" : "ul";
    return (
      <List className="rich-list">
        {items.map((it, i) => (
          <li key={i}>{inlineNodes(it)}</li>
        ))}
      </List>
    );
  }

  // A soft line break inside a paragraph stays a break — authored line breaks
  // in these strings are deliberate (addresses, sign-offs, short rules).
  return (
    <p>
      {lines.map((l, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {inlineNodes(l)}
        </Fragment>
      ))}
    </p>
  );
}

/** Render authored prose. `className` lands on the wrapper. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const raw = text
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").filter((l) => l.trim() !== ""))
    .filter((lines) => lines.length > 0);

  // Authors separate list items with a BLANK LINE as often as not:
  //     1. first thing
  //
  //     2. second thing
  // Splitting on blank lines alone would make each item its own <ol>, so every
  // item renders as "1." — which is exactly what shipped. Merge neighbouring
  // blocks that are list items of the same kind back into one list.
  const kindOf = (lines: string[]) =>
    lines.every((l) => NUMBERED.test(l))
      ? "ol"
      : lines.every((l) => BULLET.test(l))
        ? "ul"
        : "";
  const blocks: string[][] = [];
  for (const lines of raw) {
    const kind = kindOf(lines);
    const prev = blocks[blocks.length - 1];
    if (kind && prev && kindOf(prev) === kind) prev.push(...lines);
    else blocks.push([...lines]);
  }

  if (blocks.length === 0) return null;
  return (
    <div className={className}>
      {blocks.map((lines, i) => (
        <Block key={i} lines={lines} />
      ))}
    </div>
  );
}
