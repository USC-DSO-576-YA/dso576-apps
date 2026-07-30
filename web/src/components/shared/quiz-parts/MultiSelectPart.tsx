"use client";

import InlineText from "./InlineText";
import type { MultiSelectPartConfig } from "@/lib/quiz/parts";
import type { PartProps } from "./props";

// multi_select — pick exactly N / all that apply. Input: checkboxes with a
// "Choose exactly N" hint when select_count is authored (soft gate: ≥1 pick
// commits; missing picks grade wrong via set-equality). Reveal distinguishes
// THREE states so a missed pick never reads as credit: ✓ picked+correct
// ("your pick"), ○ correct-but-missed ("correct — you didn't select it"),
// ✗ picked+wrong; rationale for picked/correct options.

export default function MultiSelectPart({
  qid,
  part,
  value,
  reveal,
  onChange,
}: PartProps<MultiSelectPartConfig, string[]>) {
  const picked = new Set(value ?? []);

  if (reveal) {
    const correct = new Set(reveal.correct_options ?? []);
    return (
      <div>
        {part.options.map((o) => {
          const isCorrect = correct.has(o.id);
          const isPicked = picked.has(o.id);
          // Correct-but-missed must NOT wear the same green ✓ as a pick —
          // QA read a missed pick as full credit. Hollow amber marker instead.
          const missed = isCorrect && !isPicked;
          const mark = missed ? "○" : isCorrect ? "✓" : isPicked ? "✗" : "";
          const cls = missed
            ? "choice correct-missed"
            : isCorrect
              ? "choice correct"
              : isPicked
                ? "choice incorrect"
                : "choice";
          const rationale = reveal.option_explanations?.[o.id];
          const showRationale = isCorrect || isPicked;
          return (
            <div key={o.id} className={cls}>
              <span style={{ minWidth: 18 }}>{mark}</span>
              <span>
                <strong>({o.id})</strong> <InlineText text={o.text} />
                {isPicked && <span className="small muted"> — your pick</span>}
                {missed && (
                  <span className="small muted"> — correct, you didn&rsquo;t select it</span>
                )}
                {showRationale && rationale && (
                  <span className="small muted" style={{ display: "block", marginTop: 4 }}>
                    <InlineText text={rationale} />
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    // Preserve the option order for a stable stored answer.
    const arr = part.options.map((o) => o.id).filter((oid) => next.has(oid));
    onChange?.(arr.length > 0 ? arr : null);
  };

  return (
    <div role="group" aria-label={`Part ${part.id} options`}>
      <p className="small muted part-select-hint">
        {part.select_count !== null
          ? `Choose exactly ${part.select_count}.`
          : "Select all that apply."}
      </p>
      {part.options.map((o) => {
        const selected = picked.has(o.id);
        return (
          <label key={o.id} className={`choice${selected ? " selected" : ""}`}>
            <input
              type="checkbox"
              name={`q-${qid}-${part.id}`}
              checked={selected}
              onChange={() => toggle(o.id)}
            />
            <span>
              <strong>({o.id})</strong> <InlineText text={o.text} />
            </span>
          </label>
        );
      })}
    </div>
  );
}
