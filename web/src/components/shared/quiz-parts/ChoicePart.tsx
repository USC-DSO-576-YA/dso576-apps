"use client";

import InlineText from "./InlineText";
import type { ChoicePartConfig } from "@/lib/quiz/parts";
import type { PartProps } from "./props";

// choice — pick one option. Input: radiogroup (same look as the old MCQ
// AnswerInput). Reveal: per-option ✓/✗ from the key + rationale for the
// correct option and the student's pick (full-coverage explanations are
// authored, but only the relevant ones are shown — same policy as before).
// The student's own pick is tagged "your pick" so a green ✓ on the key row
// can't be misread as their answer when they picked something else.

export default function ChoicePart({
  qid,
  promptId,
  part,
  value,
  reveal,
  onChange,
}: PartProps<ChoicePartConfig, string>) {
  if (reveal) {
    return (
      <div>
        {part.options.map((o) => {
          const isCorrect = reveal.correct_option === o.id;
          const isPicked = value === o.id;
          const mark = isCorrect ? "✓" : isPicked ? "✗" : "";
          const cls = isCorrect ? "choice correct" : isPicked ? "choice incorrect" : "choice";
          const rationale = reveal.option_explanations?.[o.id];
          const showRationale = isCorrect || isPicked;
          return (
            <div key={o.id} className={cls}>
              <span style={{ minWidth: 18 }}>{mark}</span>
              <span>
                <strong>({o.id})</strong> <InlineText text={o.text} />
                {isPicked && <span className="small muted"> — your pick</span>}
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

  // The question prompt labels a lone radiogroup (the old a11y contract);
  // multi-part questions fall back to a per-part label.
  const labelProps = promptId
    ? { "aria-labelledby": promptId }
    : { "aria-label": `Part ${part.id} options` };
  return (
    <div role="radiogroup" {...labelProps}>
      {part.options.map((o) => {
        const selected = value === o.id;
        return (
          <label key={o.id} className={`choice${selected ? " selected" : ""}`}>
            <input
              type="radio"
              name={`q-${qid}-${part.id}`}
              checked={selected}
              onChange={() => onChange?.(o.id)}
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
