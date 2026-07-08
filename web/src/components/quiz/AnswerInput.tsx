"use client";

import CodeAnswer from "./CodeAnswer";
import InputsBox from "@/components/shared/InputsBox";
import type { ClientQuestion } from "@/lib/quiz/types";
import { BLOCK_MESSAGES } from "./messages";

// The pre-commit answer input for one question: MCQ radiogroup (labelled by
// the question prompt via promptId), coding editor, or plain textarea.

export default function AnswerInput({
  q,
  promptId,
  answerText,
  selectedChoice,
  onChange,
  notify,
}: {
  q: ClientQuestion;
  promptId: string;
  answerText: string;
  selectedChoice: string;
  onChange: (text: string, choice: string) => void;
  notify: (m: string) => void;
}) {
  if (q.type === "mcq") {
    return (
      <div role="radiogroup" aria-labelledby={promptId}>
        {(q.choices ?? []).map((c) => {
          const selected = selectedChoice === c.id;
          return (
            <label key={c.id} className={`choice${selected ? " selected" : ""}`}>
              <input
                type="radio"
                name={`q-${q.id}`}
                checked={selected}
                onChange={() => onChange(answerText, c.id)}
              />
              <span>
                <strong>({c.id})</strong> {c.text}
              </span>
            </label>
          );
        })}
      </div>
    );
  }
  if (q.is_coding) {
    return (
      <>
        {q.inputs_md && <InputsBox md={q.inputs_md} />}
        <p className="run-local-note">
          ✍️ Think it through, then draft your code here. You can copy the inputs and your own draft
          out to run locally; pasting back in is disabled — retype any fixes.
        </p>
        <CodeAnswer
          value={answerText}
          readOnly={false}
          onChange={(code) => onChange(code, selectedChoice)}
          onPasteBlocked={() => notify(BLOCK_MESSAGES.pasteCode)}
        />
      </>
    );
  }
  return (
    <>
      <textarea
        value={answerText}
        placeholder="Type your answer here…"
        aria-label="Your answer"
        onPaste={(e) => {
          e.preventDefault();
          notify(BLOCK_MESSAGES.paste);
        }}
        onChange={(e) => onChange(e.target.value, selectedChoice)}
      />
      <p className="paste-hint">Pasting is disabled here — type your own answer.</p>
    </>
  );
}
