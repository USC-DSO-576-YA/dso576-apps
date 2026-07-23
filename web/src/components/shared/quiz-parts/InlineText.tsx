"use client";

import { Fragment } from "react";

// Tiny inline renderer for table cell text / pool entries: `backtick` spans
// become <code>, everything else is plain text. Full PromptView (block
// markdown) is overkill inside a <td> and would wrap cells in <p>.

export default function InlineText({ text }: { text: string }) {
  const segs = text.split(/`([^`]*)`/);
  return (
    <>
      {segs.map((s, i) =>
        i % 2 === 1 ? <code key={i}>{s}</code> : <Fragment key={i}>{s}</Fragment>
      )}
    </>
  );
}
