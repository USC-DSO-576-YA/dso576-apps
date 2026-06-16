"use client";

import React from "react";

// Tiny, dependency-free renderer for question prompts. Prompts may contain
// fenced ```code``` blocks and inline `code`; everything else is plain text with
// preserved line breaks. (We deliberately avoid a Markdown lib to keep the
// client surface small and predictable.)

function renderInline(text: string, keyBase: string): React.ReactNode[] {
  const parts = text.split("`");
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <code key={`${keyBase}-c${i}`}>{part}</code>
    ) : (
      <React.Fragment key={`${keyBase}-t${i}`}>{part}</React.Fragment>
    )
  );
}

export default function PromptView({ text }: { text: string }) {
  const blocks = text.split(/```/);
  return (
    <>
      {blocks.map((block, i) => {
        if (i % 2 === 1) {
          // Fenced code block; drop an optional language hint on the first line.
          const firstNl = block.indexOf("\n");
          const code = firstNl >= 0 ? block.slice(firstNl + 1) : block;
          return (
            <pre key={`b${i}`}>
              <code>{code.replace(/\n$/, "")}</code>
            </pre>
          );
        }
        // Plain text: split into paragraphs on blank lines, keep single newlines.
        const paras = block.split(/\n\s*\n/).filter((p) => p.trim().length > 0);
        return paras.map((p, j) => (
          <p key={`b${i}-p${j}`} style={{ whiteSpace: "pre-wrap" }}>
            {renderInline(p, `b${i}-p${j}`)}
          </p>
        ));
      })}
    </>
  );
}
