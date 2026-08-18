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
// Supported:  **bold**   `code`   blank line = paragraph
//             "- " bullets and "1. " numbered lists

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`)/g;

/** Split one line into bold/code/plain React nodes. */
export function inlineNodes(text: string): ReactNode[] {
  return text.split(INLINE).filter(Boolean).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={i}>{part.slice(1, -1)}</code>;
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
