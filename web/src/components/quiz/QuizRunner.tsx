"use client";

import { useCallback, useRef, useState } from "react";
import QuestionCard from "./QuestionCard";
import ReviewSummary from "./ReviewSummary";
import { GenerateMore } from "./extras";
import { renderRevealItem } from "@/lib/quiz/download";
import { quizHeading } from "@/lib/quiz/quizzes";
import type { AttemptState, ClientItem } from "@/lib/quiz/types";

// The signed-in quiz flow: title card + progress, one QuestionCard at a time,
// review mode, and the pool-exhausted GenerateMore card.

export default function QuizRunner({
  state,
  setState,
  setToast,
  notify,
}: {
  state: AttemptState;
  setState: React.Dispatch<React.SetStateAction<AttemptState | null>>;
  setToast: (s: string) => void;
  notify: (s: string) => void;
}) {
  const items = [...state.items].sort(
    (a, b) => a.question.order_index - b.question.order_index
  );
  const required = state.module.required_count;
  const exhausted = state.pool_committed >= state.pool_size && state.pool_size > 0;

  const [idx, setIdx] = useState(() => {
    const firstUncommitted = items.findIndex((it) => !it.is_committed);
    return firstUncommitted >= 0 ? firstUncommitted : 0;
  });
  const [skipConfirm, setSkipConfirm] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  // Append-only review cache: question_id -> its rendered Markdown block. Maintained
  // incrementally — exactly ONE block is (re)rendered whenever an item is committed
  // or its eval lands (see patchItem). The review view and "Save to Markdown" are
  // then served from in-memory state / this cache with no DB round-trip (amortized
  // O(1) maintain; numbering is fixed up at render time).
  const mdCache = useRef<Map<string, string>>(new Map());

  const patchItem = useCallback(
    (questionId: string, patch: Partial<ClientItem>) => {
      setState((prev) => {
        if (!prev) return prev;
        const nextItems = prev.items.map((it) =>
          it.question.id === questionId ? { ...it, ...patch } : it
        );
        const poolCommitted = nextItems.filter((it) => it.is_committed).length;
        const homeworkCommitted = nextItems.filter(
          (it) => it.is_committed && it.question.is_homework
        ).length;
        // Re-render just this one item's Markdown block if it's now committed.
        const patched = nextItems.find((it) => it.question.id === questionId);
        if (patched?.is_committed) {
          mdCache.current.set(questionId, renderRevealItem(patched, 0));
        }
        return {
          ...prev,
          items: nextItems,
          pool_committed: poolCommitted,
          homework_committed: homeworkCommitted,
        };
      });
    },
    [setState]
  );

  if (exhausted) {
    return <GenerateMore state={state} setToast={setToast} />;
  }

  const item = items[idx];

  const titleCard = (
    <div className="card">
      <div className="spread">
        <h1 style={{ fontSize: "1.3rem" }}>
          {quizHeading(state.module.quiz_number, state.module.label)}
        </h1>
      </div>
      {state.module.description && (
        <p className="muted small">{state.module.description}</p>
      )}

      <ProgressMeters homework={state.homework_committed} required={required} />
    </div>
  );

  if (reviewing) {
    return (
      <>
        {titleCard}
        <ReviewSummary
          state={state}
          mdCache={mdCache}
          onBack={() => setReviewing(false)}
          setToast={setToast}
          notify={notify}
        />
      </>
    );
  }

  const practiceDone = state.homework_committed >= required;

  return (
    <>
      {titleCard}

      {/* Persistent "you're done" state AT the question position too — the
          title-card meter alone was easy to scroll past. */}
      {practiceDone && (
        <p className="small good" style={{ margin: "0 0 8px" }}>
          {PRACTICE_DONE_MESSAGE}
        </p>
      )}

      {/* Route section header: questions are route-grouped (plan §7); the
          module's route_labels name each group for orientation. */}
      {state.module.route_labels[item.question.route] && (
        <p className="route-header small muted">
          {item.question.route} · {state.module.route_labels[item.question.route]}
        </p>
      )}

      <QuestionCard
        key={item.question.id}
        item={item}
        skipConfirm={skipConfirm}
        setSkipConfirm={setSkipConfirm}
        onPatch={(patch) => patchItem(item.question.id, patch)}
        setToast={setToast}
        notify={notify}
      />

      <div className="card">
        <div className="row">
          <button className="secondary" onClick={() => setReviewing(true)}>
            Review answers so far
          </button>
          <button
            className="secondary"
            disabled={idx === items.length - 1 || !item.is_committed}
            onClick={() => setIdx(idx + 1)}
          >
            Next →
          </button>
        </div>
      </div>
    </>
  );
}

// Terminology (2026-07 student-experience pass): the weekly quiz obligation is
// "required practice" everywhere on /quiz and /me — "Homework" is reserved for
// the /hw repo work. UI copy only; ids/fields (homework_committed, is_homework)
// keep their names.
export const PRACTICE_DONE_MESSAGE =
  "Week's practice complete ✓ — recorded for participation. Extra questions are optional practice.";

function ProgressMeters({
  homework,
  required,
}: {
  homework: number;
  required: number;
}) {
  const done = Math.min(homework, required);
  const hwDone = homework >= required;
  return (
    <div style={{ marginTop: 8 }}>
      <div className="row">
        <div
          className="progressbar"
          role="progressbar"
          aria-label="Required practice progress"
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={required}
        >
          <span style={{ width: `${(done / Math.max(1, required)) * 100}%` }} />
        </div>
        <span className="small muted">
          {hwDone ? "Required practice complete ✓" : `Required practice: ${done}/${required}`}
        </span>
      </div>
      {hwDone && (
        <p className="small good" style={{ margin: "6px 0 0" }}>
          {PRACTICE_DONE_MESSAGE}
        </p>
      )}
    </div>
  );
}
