"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QuestionCard from "./QuestionCard";
import ReviewSummary from "./ReviewSummary";
import { GenerateMore } from "./extras";
import { renderRevealItem } from "@/lib/quiz/download";
import { quizHeading } from "@/lib/quiz/quizzes";
import { homeworkJustCompleted } from "@/lib/me/nudge";
import {
  deriveSampleUi,
  HONOR_TEXT,
  meterText,
  practiceDoneMessage,
  questionHeading,
  sampleOf,
  signpostText,
  type SampleUi,
} from "./sampleState";
import type { AttemptState, ClientItem } from "@/lib/quiz/types";

// The signed-in quiz flow (sample-quizzes model — SAMPLE_QUIZZES_PLAN.md,
// "Student UI"): title card with the stakes signpost + sample meter, one
// QuestionCard at a time under a "Sample quiz k of E · Question j of …"
// heading, transient sample-boundary/celebration cards after THIS visit's
// commits, review mode, and the pool-exhausted GenerateMore endgame — which
// replaces the runner only on NAVIGATION, never over a just-committed reveal.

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
  const ui = deriveSampleUi(state);
  const exhausted = state.pool_committed >= state.pool_size && state.pool_size > 0;

  const [idx, setIdx] = useState(() => {
    const firstUncommitted = items.findIndex((it) => !it.is_committed);
    return firstUncommitted >= 0 ? firstUncommitted : 0;
  });
  const [skipConfirm, setSkipConfirm] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  // Endgame precedence (plan): GenerateMore replaces the runner ONLY on
  // navigation after full pool exhaustion — a commit that exhausts the pool
  // keeps the reveal (and arriving AI feedback) on screen. Landing on an
  // already-exhausted attempt goes straight to the endgame.
  const [endgame, setEndgame] = useState(exhausted);
  // When the E boundary coincides with exhaustion, the single celebration
  // line renders INSIDE the GenerateMore card (visit-only, no stale ceremony).
  const [celebrateInEndgame, setCelebrateInEndgame] = useState(false);

  // Sample boundary = a re-labeled Next card, transient and driven by a commit
  // THIS visit (the CheckinNudge visit-only pattern) — never derived from
  // position, so a returning student lands on the next uncommitted question
  // with no stale ceremony. `celebrated` marks the E boundary: the ONE
  // celebration, which also absorbs the check-in ask for the visit.
  const prevDone = useRef<number | null>(null);
  const prevHomework = useRef<number | null>(null);
  const [boundary, setBoundary] = useState<{
    sample: number; // 0-based sample that just completed
    celebrated: boolean;
  } | null>(null);
  useEffect(() => {
    const pd = prevDone.current;
    const ph = prevHomework.current;
    prevDone.current = ui.samplesDone;
    prevHomework.current = state.homework_committed;
    if (pd !== null && ui.samplesDone > pd) {
      setBoundary({
        sample: ui.samplesDone - 1,
        celebrated:
          ph !== null &&
          homeworkJustCompleted(ph, state.homework_committed, state.module.required_total),
      });
    }
  }, [ui.samplesDone, state.homework_committed, state.module.required_total]);

  // Append-only review cache: question_id -> its rendered Markdown block. Maintained
  // incrementally — exactly ONE block is (re)rendered whenever an item is committed
  // or its eval lands (see patchItem). The review view and "Save to Markdown" are
  // then served from in-memory state / this cache with no DB round-trip (amortized
  // O(1) maintain; heading numbering is fixed up at render time).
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

  if (endgame) {
    return (
      <GenerateMore state={state} setToast={setToast} celebrate={celebrateInEndgame} />
    );
  }

  const item = items[idx];
  const atPoolEnd = idx >= items.length - 1;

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
      {/* Stakes signpost — once, gently, templated on E_eff. */}
      <p className="muted small">{signpostText(ui.expected)}</p>
      {/* Honor statement — the syllabus/handout rule, once, muted. */}
      <p className="muted small">{HONOR_TEXT}</p>

      <SampleMeter ui={ui} />

      {/* Quiet steady-state line once the participation set is done — exactly
          ONE instance (the one-time celebration card carries the loud version
          at the crossing itself, so don't stack the two). */}
      {ui.allExpectedDone && !boundary?.celebrated && (
        <p className="small good" style={{ margin: "6px 0 0" }}>
          {practiceDoneMessage(ui.expected)}
        </p>
      )}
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

  // Advance out of a boundary card: next question, or (past the last pool
  // question) into the GenerateMore endgame — carrying the celebration inside
  // it when the E boundary coincided with exhaustion.
  const advance = () => {
    const celebrated = boundary?.celebrated ?? false;
    setBoundary(null);
    if (idx < items.length - 1) {
      setIdx(idx + 1);
    } else {
      setCelebrateInEndgame(celebrated);
      setEndgame(true);
    }
  };

  // The boundary card only decorates the sample that JUST completed — once the
  // student moves on (or on any later visit) it is gone.
  const showBoundary =
    boundary !== null &&
    item.is_committed &&
    sampleOf(state.module, item.question.order_index) === boundary.sample;

  return (
    <>
      {titleCard}

      {/* Position heading (replaces the old standalone route line — the route
          label now lives in the QuestionCard pill row). */}
      <h2 className="route-header" style={{ fontSize: "1rem" }}>
        {questionHeading(state.module, state.pool_size, item.question.order_index)}
      </h2>

      <QuestionCard
        key={item.question.id}
        item={item}
        routeLabel={state.module.route_labels[item.question.route] ?? null}
        skipConfirm={skipConfirm}
        setSkipConfirm={setSkipConfirm}
        onPatch={(patch) => patchItem(item.question.id, patch)}
        setToast={setToast}
        notify={notify}
      />

      {showBoundary ? (
        boundary.celebrated && !atPoolEnd ? (
          // The E boundary — the SINGLE celebration; it absorbs the check-in
          // ask (inline /me link), so no separate CheckinNudge this visit.
          <div className="card" role="status">
            <p className="good" style={{ margin: 0 }}>
              All {ui.expected} sample quizzes done — recorded for participation ✓.
              Everything past this point is optional extra practice.
            </p>
            <p className="small" style={{ margin: "8px 0 0" }}>
              Got 30 seconds?{" "}
              <a href="/me#checkin">Tell your instructor how it&rsquo;s going &rarr;</a>
            </p>
            <div className="row" style={{ marginTop: 12 }}>
              <button onClick={advance}>Start sample quiz {boundary.sample + 2} &rarr;</button>
              <button className="secondary" onClick={() => setReviewing(true)}>
                Review answers so far
              </button>
            </div>
          </div>
        ) : (
          // Sample boundary: the re-labeled Next card — zero extra clicks,
          // never a separate screen; the reveal above stays fully visible.
          <div className="card" role="status">
            <p className="good" style={{ margin: 0 }}>
              Sample quiz {boundary.sample + 1} complete ✓
            </p>
            <div className="row" style={{ marginTop: 12 }}>
              <button onClick={advance}>
                {atPoolEnd ? <>Continue &rarr;</> : <>Start sample quiz {boundary.sample + 2} &rarr;</>}
              </button>
              <button className="secondary" onClick={() => setReviewing(true)}>
                Review answers so far
              </button>
            </div>
          </div>
        )
      ) : (
        <div className="card">
          <div className="row">
            <button className="secondary" onClick={() => setReviewing(true)}>
              Review answers so far
            </button>
            <button
              className="secondary"
              disabled={!item.is_committed || (atPoolEnd && !exhausted)}
              onClick={() => {
                if (idx < items.length - 1) setIdx(idx + 1);
                else setEndgame(true);
              }}
            >
              {atPoolEnd && exhausted ? <>Continue &rarr;</> : <>Next &rarr;</>}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** The sample-ladder meter: "Sample quizzes: 2 of 6 · sample 3 in progress
 *  (question 1 of 2)"; past E_eff the same in-progress sub-state continues:
 *  "6 of 6 ✓ · +2 extra done · sample 9 (extra) in progress (question 1 of
 *  2)" — bare "6 of 6 ✓ …" only once the pool is fully committed (GenerateMore
 *  takes over). aria-valuetext mirrors the full sentence; the chip/✓ are real
 *  text. */
function SampleMeter({ ui }: { ui: SampleUi }) {
  const text = meterText(ui);
  return (
    <div style={{ marginTop: 8 }}>
      <div className="row">
        <div
          className="progressbar"
          role="progressbar"
          aria-label="Sample quiz progress"
          aria-valuenow={ui.doneShown}
          aria-valuemin={0}
          aria-valuemax={ui.expected}
          aria-valuetext={text}
        >
          <span
            style={{ width: `${(ui.doneShown / Math.max(1, ui.expected)) * 100}%` }}
          />
        </div>
        <span className="small muted">{text}</span>
      </div>
    </div>
  );
}
