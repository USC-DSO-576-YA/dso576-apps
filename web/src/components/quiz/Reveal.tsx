"use client";

import { useState } from "react";
import PromptView from "@/components/shared/PromptView";
import PartList from "@/components/shared/quiz-parts/PartView";
import { fetchRetry } from "@/lib/clientFetch";
import type { PartAnswer } from "@/lib/quiz/parts";
import type { ClientItem } from "@/lib/quiz/types";
import { ERROR_MESSAGES } from "./messages";

// The post-commit reveal for one item: every part's marks/answers via the
// SHARED per-part components (the same ones /me and the dossier use), the
// auto-parts summary, the async AI-feedback block for open parts, and the
// question-level closing walkthrough. The container is a polite live region
// (tabIndex -1 so QuestionCard can move focus here on commit): screen readers
// hear the pending → done/failed transition and the AI feedback arriving.

export default function Reveal({
  item,
  answers,
  setToast,
  revealRef,
}: {
  item: ClientItem;
  /** The (possibly locally-newer) answers to render marks against. */
  answers: Record<string, PartAnswer>;
  setToast: (s: string) => void;
  revealRef?: React.Ref<HTMLDivElement>;
}) {
  const q = item.question;
  const r = item.reveal!;
  const [reEvaluating, setReEvaluating] = useState(false);

  // A bare correct/incorrect verdict is only honest for auto-only questions
  // (§4 semantics); hybrids show the auto-parts fraction instead.
  const autoOnly = r.auto_parts_total > 0 && !r.has_open_parts;

  return (
    <div className="reveal" ref={revealRef} tabIndex={-1} aria-live="polite">
      {autoOnly && r.is_correct !== null && (
        <p className={`verdict-chip ${r.is_correct ? "good" : "bad"}`}>
          {r.is_correct ? "Correct ✓" : "Incorrect ✗"}
        </p>
      )}
      {!autoOnly && r.auto_parts_total > 0 && (
        <p className="verdict-chip">
          Auto-graded parts: {r.auto_parts_correct}/{r.auto_parts_total} correct
        </p>
      )}

      <PartList qid={q.id} parts={q.parts} answers={answers} reveal={r} />

      {r.has_open_parts && (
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
      )}

      {r.eval_status === "done" && r.ai_evaluation?.feedback_markdown && (
        <div className="ai-feedback">
          <PromptView text={r.ai_evaluation.feedback_markdown} />
          <p className="small muted" style={{ marginTop: 4 }}>
            AI feedback is a study aid and can be wrong.
          </p>
        </div>
      )}

      {r.explanation && (
        <div className="qcontent model-answer" style={{ marginTop: 12 }}>
          <p className="muted small" style={{ marginBottom: 4 }}>
            Walkthrough:
          </p>
          <PromptView text={r.explanation} />
        </div>
      )}
    </div>
  );
}
