"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PromptView from "@/components/shared/PromptView";
import SaveIndicator, { type SaveStatus, type SaveErrorKind } from "@/components/shared/SaveIndicator";
import AnswerInput from "./AnswerInput";
import Reveal from "./Reveal";
import { fetchRetry } from "@/lib/quiz/clientFetch";
import type { ClientItem, ItemReveal } from "@/lib/quiz/types";
import { ERROR_MESSAGES, blockHandlers } from "./messages";

// One question: prompt + answer input + autosave indicator + commit-to-reveal.
// On commit, focus moves to the reveal container (a polite live region — see
// Reveal.tsx) so screen readers land on the verdict and hear the async AI
// feedback arrive, matching the /class announcement pattern.

export default function QuestionCard({
  item,
  skipConfirm,
  setSkipConfirm,
  onPatch,
  setToast,
  notify,
}: {
  item: ClientItem;
  skipConfirm: boolean;
  setSkipConfirm: (b: boolean) => void;
  onPatch: (patch: Partial<ClientItem>) => void;
  setToast: (s: string) => void;
  notify: (s: string) => void;
}) {
  const q = item.question;
  const [answerText, setAnswerText] = useState(item.answer_text ?? "");
  const [selectedChoice, setSelectedChoice] = useState(item.selected_choice ?? "");
  const [confirming, setConfirming] = useState(false);
  const [committing, setCommitting] = useState(false);
  // A failed commit stays visible (inline, next to the button) until a retry
  // succeeds — a 5s toast alone left the question looking committable with no
  // trace of the failure.
  const [commitFailed, setCommitFailed] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<SaveErrorKind>("network");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The prompt element labels the MCQ radiogroup (aria-labelledby beats a
  // generic "Answer options" label).
  const promptId = `quiz-prompt-${q.id}`;

  // Focus lands on the reveal right after THIS visit's commit — never on a
  // reload of an already-committed item.
  const revealRef = useRef<HTMLDivElement | null>(null);
  const focusReveal = useRef(false);
  useEffect(() => {
    if (item.is_committed && item.reveal && focusReveal.current) {
      focusReveal.current = false;
      revealRef.current?.focus();
    }
  }, [item.is_committed, item.reveal]);

  const answered =
    q.type === "mcq"
      ? selectedChoice.length > 0
      : answerText.trim().length >= q.min_answer_chars;
  const tooShort =
    q.type === "short_answer" && answerText.trim().length < q.min_answer_chars;

  // Draft autosave (only while uncommitted). Drives the SaveIndicator so the
  // save lifecycle is visible + announced (aria-live), like /class autosave.
  const save = useCallback(
    async (value: { answer_text: string; selected_choice: string }) => {
      setSaveStatus("saving");
      try {
        const res = await fetchRetry("/api/quiz/response", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question_id: q.id,
            answer_text: q.type === "short_answer" ? value.answer_text : null,
            selected_choice: q.type === "mcq" ? value.selected_choice : null,
          }),
          keepalive: true,
        });
        if (!res.ok) {
          setSaveError("server");
          setSaveStatus("error");
          return;
        }
        setSaveStatus("saved");
      } catch {
        setSaveError("network");
        setSaveStatus("error");
      }
    },
    [q.id, q.type]
  );

  const onAnswerChange = (text: string, choice: string) => {
    setAnswerText(text);
    setSelectedChoice(choice);
    if (timer.current) clearTimeout(timer.current);
    if (q.type === "mcq") {
      void save({ answer_text: text, selected_choice: choice });
    } else {
      setSaveStatus("saving");
      timer.current = setTimeout(() => void save({ answer_text: text, selected_choice: choice }), 700);
    }
  };

  const pollEvaluation = useCallback(
    async (attemptsLeft = 12) => {
      if (attemptsLeft <= 0) return;
      await new Promise((r) => setTimeout(r, 2000));
      const res = await fetchRetry(
        `/api/quiz/evaluation?question_id=${encodeURIComponent(q.id)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const body = (await res.json()) as { reveal: ItemReveal };
      onPatch({ reveal: body.reveal });
      if (body.reveal.eval_status === "pending") void pollEvaluation(attemptsLeft - 1);
    },
    [q.id, onPatch]
  );

  const doCommit = async () => {
    setConfirming(false);
    setCommitting(true);
    setCommitFailed(false);
    if (timer.current) {
      clearTimeout(timer.current);
      void save({ answer_text: answerText, selected_choice: selectedChoice });
    }
    try {
      const res = await fetchRetry("/api/quiz/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question_id: q.id }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setToast(ERROR_MESSAGES[b.error ?? ""] ?? ERROR_MESSAGES.server_error);
        setCommitFailed(true);
        setCommitting(false);
        return;
      }
      const body = (await res.json()) as { reveal: ItemReveal };
      focusReveal.current = true;
      onPatch({
        is_committed: true,
        reveal: body.reveal,
        answer_text: answerText,
        selected_choice: selectedChoice,
      });
      if (body.reveal.eval_status === "pending") void pollEvaluation();
    } catch {
      setToast(ERROR_MESSAGES.server_error);
      setCommitFailed(true);
    } finally {
      setCommitting(false);
    }
  };

  const onCommitClick = () => {
    if (skipConfirm) return void doCommit();
    setConfirming(true);
  };

  return (
    <div className="card">
      <div className="spread" style={{ marginBottom: 12 }}>
        <span className="pill">
          {q.type === "mcq" ? "Multiple choice" : "Short answer"}
          {q.is_homework ? "" : " · extra practice"}
        </span>
      </div>

      <div className="qcontent" id={promptId} {...blockHandlers(notify)}>
        <PromptView text={q.prompt} />
      </div>

      {item.is_committed && item.reveal ? (
        <Reveal
          item={item}
          answerText={answerText}
          selectedChoice={selectedChoice}
          setToast={setToast}
          revealRef={revealRef}
        />
      ) : (
        <>
          <AnswerInput
            q={q}
            promptId={promptId}
            answerText={answerText}
            selectedChoice={selectedChoice}
            onChange={onAnswerChange}
            notify={notify}
          />
          <SaveIndicator
            status={saveStatus}
            errorKind={saveError}
            onRetry={() => void save({ answer_text: answerText, selected_choice: selectedChoice })}
          />
          {!confirming ? (
            <div style={{ marginTop: 16 }}>
              <button disabled={!answered || committing} onClick={onCommitClick}>
                {committing ? "Committing…" : "Commit answer"}
              </button>
              {commitFailed && !committing && (
                <p className="error" role="alert" style={{ marginTop: 6 }}>
                  Commit didn&rsquo;t go through — your answer is still saved.{" "}
                  <button className="secondary" onClick={() => void doCommit()}>
                    Retry
                  </button>
                </p>
              )}
              {!answered && (
                <p className="small muted" style={{ marginTop: 6 }}>
                  {tooShort
                    ? `Write at least ${q.min_answer_chars} characters (you have ${answerText.trim().length}).`
                    : "Answer the question to commit. Committing is final and reveals the answer."}
                </p>
              )}
            </div>
          ) : (
            <div className="confirm-inline" style={{ marginTop: 16 }}>
              <span className="small">Commit is final — reveal the answer?</span>
              <div className="row" style={{ marginTop: 8 }}>
                <button disabled={committing} onClick={doCommit}>
                  Yes, commit
                </button>
                <button className="secondary" onClick={() => setConfirming(false)}>
                  Keep editing
                </button>
                <label className="small muted" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    type="checkbox"
                    onChange={(e) => setSkipConfirm(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  Don&apos;t ask again this quiz
                </label>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
