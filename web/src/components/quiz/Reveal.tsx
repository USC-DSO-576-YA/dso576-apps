"use client";

import { useState } from "react";
import PromptView from "@/components/shared/PromptView";
import CodeAnswer from "./CodeAnswer";
import { fetchRetry } from "@/lib/quiz/clientFetch";
import type { ClientItem } from "@/lib/quiz/types";
import { ERROR_MESSAGES } from "./messages";

// The post-commit reveal for one item (MCQ key + rationales, or the student's
// short answer + async AI feedback + model answer). The container is a polite
// live region (tabIndex -1 so QuestionCard can move focus here on commit):
// screen readers hear the pending → done/failed transition and the AI
// feedback arriving, matching the /class announcement pattern.

export default function Reveal({
  item,
  answerText,
  selectedChoice,
  setToast,
  revealRef,
}: {
  item: ClientItem;
  answerText: string;
  selectedChoice: string;
  setToast: (s: string) => void;
  revealRef?: React.Ref<HTMLDivElement>;
}) {
  const q = item.question;
  const r = item.reveal!;
  const [reEvaluating, setReEvaluating] = useState(false);

  if (q.type === "mcq") {
    return (
      <div className="reveal" ref={revealRef} tabIndex={-1} aria-live="polite">
        {(q.choices ?? []).map((c) => {
          const isCorrect = r.correct_choice === c.id;
          const isPicked = selectedChoice === c.id;
          const mark = isCorrect ? "✓" : isPicked ? "✗" : "";
          const cls = isCorrect ? "choice correct" : isPicked ? "choice incorrect" : "choice";
          const rationale = r.choice_explanations?.[c.id];
          const showRationale = isCorrect || isPicked;
          return (
            <div key={c.id} className={cls}>
              <span style={{ minWidth: 18 }}>{mark}</span>
              <span>
                <strong>({c.id})</strong> {c.text}
                {showRationale && rationale && (
                  <span className="small muted" style={{ display: "block", marginTop: 4 }}>
                    {rationale}
                  </span>
                )}
              </span>
            </div>
          );
        })}
        {r.explanation && (
          <p style={{ marginTop: 10 }}>
            <strong>Why:</strong> {r.explanation}
          </p>
        )}
      </div>
    );
  }

  // Short answer.
  return (
    <div className="reveal" ref={revealRef} tabIndex={-1} aria-live="polite">
      <p className="muted small" style={{ marginBottom: 4 }}>
        Your answer:
      </p>
      {q.is_coding ? (
        <CodeAnswer value={answerText} readOnly onChange={() => {}} />
      ) : (
        <p style={{ whiteSpace: "pre-wrap" }}>{answerText || "(not answered)"}</p>
      )}

      <div style={{ marginTop: 12 }}>
        {r.eval_status === "pending" && (
          <div className="checking-wrap">
            <span className="verdict-chip pending">
              <span className="spinner" aria-hidden="true" />
              Checking your answer…
            </span>
            <span className="small muted">AI feedback usually takes about 10 seconds.</span>
          </div>
        )}
        {r.eval_status === "failed" && (
          <span className="verdict-chip failed">
            Couldn&apos;t evaluate — your answer is recorded.{" "}
            <button
              className="secondary"
              disabled={reEvaluating}
              onClick={async () => {
                setReEvaluating(true);
                await fetchRetry("/api/quiz/evaluation", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ question_id: q.id }),
                }).catch(() => setToast(ERROR_MESSAGES.server_error));
                window.location.reload();
              }}
            >
              Try again
            </button>
          </span>
        )}
      </div>

      {r.eval_status === "done" && r.ai_evaluation?.feedback_markdown && (
        <div className="ai-feedback">
          <PromptView text={r.ai_evaluation.feedback_markdown} />
          <p className="small muted" style={{ marginTop: 4 }}>
            AI feedback is a study aid and can be wrong.
          </p>
        </div>
      )}

      {r.ideal_answer && (
        <div style={{ marginTop: 12 }}>
          <p className="muted small" style={{ marginBottom: 4 }}>
            Model answer:
          </p>
          <div className="qcontent model-answer">
            <PromptView text={r.ideal_answer} />
          </div>
        </div>
      )}
    </div>
  );
}
