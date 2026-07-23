"use client";

import { Fragment } from "react";
import type { BlanksPartConfig } from "@/lib/quiz/parts";
import type { PartProps } from "./props";

// blanks — inline "{{b1}}" blanks in a code/prose template. language "python"
// (anything but undefined/"text") renders the template as fenced-code styling
// with inline inputs; prose templates render as running text. Reveal: each
// blank shows the student's value with ✓/✗ from the STORED grade + the
// expected value when wrong.

const BLOCK_PASTE_MSG = "Pasting is disabled by design — type your own response.";

/** Template split: even segments are literal text, odd segments are blank ids. */
function splitTemplate(template: string): string[] {
  return template.split(/\{\{([A-Za-z0-9_]+)\}\}/g);
}

export default function BlanksPart({
  part,
  value,
  reveal,
  onChange,
  notify,
}: PartProps<BlanksPartConfig, Record<string, string>>) {
  const cells = value ?? {};
  const segs = splitTemplate(part.template);
  const isCode = part.language !== undefined && part.language !== "text";

  const setBlank = (blankId: string, v: string) => {
    const next: Record<string, string> = { ...cells };
    if (v.trim() === "") delete next[blankId]; // empty-cell convention
    else next[blankId] = v;
    onChange?.(Object.keys(next).length > 0 ? next : null);
  };

  const renderSlot = (blankId: string, i: number) => {
    if (reveal) {
      const got = cells[blankId] ?? "";
      const ok = reveal.cells?.[blankId] === true;
      const expected = reveal.expected?.[blankId];
      return (
        <span key={i} className={ok ? "cell-mark cell-good" : "cell-mark cell-bad"}>
          <span aria-hidden="true">{ok ? "✓" : "✗"}</span>
          {got !== "" ? got : "____"}
          {!ok && expected !== undefined && (
            <span className="cell-expected"> → {expected}</span>
          )}
        </span>
      );
    }
    return (
      <input
        key={i}
        type="text"
        className="blank-input"
        aria-label={`Blank ${blankId}`}
        size={Math.max(6, (cells[blankId] ?? "").length + 2)}
        value={cells[blankId] ?? ""}
        onChange={(e) => setBlank(blankId, e.target.value)}
        onPaste={(e) => {
          e.preventDefault();
          notify?.(BLOCK_PASTE_MSG);
        }}
      />
    );
  };

  const body = segs.map((seg, i) =>
    i % 2 === 1 ? renderSlot(seg, i) : <Fragment key={i}>{seg}</Fragment>
  );

  if (isCode) {
    return (
      <pre className="blanks-code">
        <code>{body}</code>
      </pre>
    );
  }
  return <p className="blanks-prose">{body}</p>;
}
