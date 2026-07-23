"use client";

import PromptView from "@/components/shared/PromptView";
import { DEFAULT_MIN_CHARS, type TextPartConfig } from "@/lib/quiz/parts";
import type { PartProps } from "./props";

// text — free prose, AI-graded. Input: paste-blocked textarea with the HARD
// min_chars gate surfaced inline (the one deliberate gate asymmetry — it
// protects AI-eval quality). Reveal: the student's answer + the model answer;
// the shared AI-feedback block renders once per question (Reveal.tsx), not per
// part.

const BLOCK_PASTE_MSG = "Pasting is disabled by design — type your own response.";

export default function TextPart({
  part,
  value,
  reveal,
  onChange,
  notify,
}: PartProps<TextPartConfig, string>) {
  if (reveal) {
    return (
      <div>
        <p className="muted small" style={{ marginBottom: 4 }}>
          Your answer:
        </p>
        <p style={{ whiteSpace: "pre-wrap" }}>{value || "(not answered)"}</p>
        {reveal.model_answer !== undefined && (
          <div style={{ marginTop: 12 }}>
            <p className="muted small" style={{ marginBottom: 4 }}>
              Model answer:
            </p>
            <div className="qcontent model-answer">
              <PromptView text={reveal.model_answer} />
            </div>
          </div>
        )}
      </div>
    );
  }

  const minChars = part.min_chars ?? DEFAULT_MIN_CHARS;
  const len = (value ?? "").trim().length;
  return (
    <>
      <textarea
        value={value ?? ""}
        placeholder="Type your answer here…"
        aria-label={`Your answer for part ${part.id}`}
        onPaste={(e) => {
          e.preventDefault();
          notify?.(BLOCK_PASTE_MSG);
        }}
        onChange={(e) => onChange?.(e.target.value.length > 0 ? e.target.value : null)}
      />
      <p className="paste-hint">
        Pasting is disabled here — type your own answer.
        {len < minChars && (
          <> Write at least {minChars} characters (you have {len}).</>
        )}
      </p>
    </>
  );
}
