"use client";

import CodeAnswer from "@/components/shared/CodeAnswer";
import InputsBox from "@/components/shared/InputsBox";
import { DEFAULT_MIN_CHARS, type CodePartConfig } from "@/lib/quiz/parts";
import type { PartProps } from "./props";

// code — Python editor (paste-blocked, same closed-book policy as before).
// Input: the copyable InputsBox (when inputs are authored), the run-local
// note, and the CodeAnswer editor seeded with the starter snippet. Reveal:
// the student's code read-only + the model answer.

const BLOCK_PASTE_CODE_MSG =
  "Pasting is disabled — you can copy your draft OUT to test, but retype any fixes here so you understand every line.";

export default function CodePart({
  part,
  value,
  reveal,
  onChange,
  notify,
}: PartProps<CodePartConfig, string>) {
  if (reveal) {
    return (
      <div>
        <p className="muted small" style={{ marginBottom: 4 }}>
          Your answer:
        </p>
        <CodeAnswer value={value ?? ""} readOnly onChange={() => {}} />
        {reveal.model_answer !== undefined && (
          <div style={{ marginTop: 12 }}>
            <p className="muted small" style={{ marginBottom: 4 }}>
              Model answer:
            </p>
            <CodeAnswer value={reveal.model_answer} readOnly onChange={() => {}} />
          </div>
        )}
      </div>
    );
  }

  const minChars = part.min_chars ?? DEFAULT_MIN_CHARS;
  const len = (value ?? "").trim().length;
  return (
    <>
      {part.inputs && <InputsBox md={part.inputs} />}
      <p className="run-local-note">
        ✍️ Think it through, then draft your code here. You can copy the inputs and your own draft
        out to run locally; pasting back in is disabled — retype any fixes.
      </p>
      <CodeAnswer
        // The starter snippet pre-fills the editor; it only becomes the stored
        // answer once the student edits (every edit autosaves the full text).
        value={value ?? part.starter ?? ""}
        readOnly={false}
        onChange={(code) => onChange?.(code.length > 0 ? code : null)}
        onPasteBlocked={() => notify?.(BLOCK_PASTE_CODE_MSG)}
      />
      {len < minChars && (
        <p className="paste-hint">
          Write at least {minChars} characters (you have {len}).
        </p>
      )}
    </>
  );
}
