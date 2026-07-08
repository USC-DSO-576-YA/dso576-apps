"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SignInCard from "@/components/shared/SignInCard";
import CheckinNudge from "@/components/shared/CheckinNudge";
import { useAntiCopy } from "@/components/shared/useAntiCopy";
import { homeworkJustCompleted } from "@/lib/me/nudge";
import { fetchRetry } from "@/lib/clientFetch";
import type { AttemptState } from "@/lib/quiz/types";
import QuizRunner from "./QuizRunner";
import { Toast } from "./extras";
import { BLOCK_MESSAGES, ERROR_MESSAGES, QUIZ_ANTI_COPY_RULES, type Notice } from "./messages";

// The practice-quiz client entry (ported from practice_quiz_demo StudentApp.tsx,
// split into per-piece files: QuizRunner → QuestionCard → AnswerInput/Reveal,
// ReviewSummary, extras, messages). The old entry/code-entry/SSO machinery is
// GONE (plan §3): when signed out we render the shared inline SignInCard (the
// URL never changes); when signed in, the dso_session cookie identifies the
// student and GET /api/quiz/attempt loads their section's current quiz. The
// autosave / commit -> reveal / async AI-eval UX is identical to the old app.
// The app-level header and code display also died here — that's the shared
// TopBar's job now.

export default function QuizApp() {
  const [loading, setLoading] = useState(true);
  // "signin" replaces the old code-entry phase: the shared SignInCard renders
  // inline and signing in re-loads the attempt without a URL change.
  const [phase, setPhase] = useState<"signin" | "quiz">("signin");
  const [state, setState] = useState<AttemptState | null>(null);
  const [toast, setToastState] = useState<Notice | null>(null);
  // Track the quiz number we loaded so a mid-session section flip is detectable.
  const loadedQuiz = useRef<number | null>(null);
  const [movedTo, setMovedTo] = useState<number | null>(null);
  // One-time check-in nudge (plan §5b): fires when the homework set COMPLETES
  // during this visit (committed count crosses required_count). Dismissal is
  // visit-only by design — nothing is persisted.
  const prevHomework = useRef<number | null>(null);
  const [nudge, setNudge] = useState(false);

  useEffect(() => {
    if (!state) return;
    const prev = prevHomework.current;
    prevHomework.current = state.homework_committed;
    if (
      prev !== null &&
      homeworkJustCompleted(prev, state.homework_committed, state.module.required_count)
    ) {
      setNudge(true);
    }
  }, [state]);

  const setToast = useCallback((msg: string) => setToastState({ msg, kind: "error" }), []);
  const notify = useCallback((msg: string) => setToastState({ msg, kind: "notice" }), []);
  const clearToast = useCallback(() => setToastState(null), []);

  // Anti-cheat keyboard deterrents (shared hook; quiz rules in ./messages).
  useAntiCopy({
    enabled: phase !== "signin",
    messages: BLOCK_MESSAGES,
    rules: QUIZ_ANTI_COPY_RULES,
    notify,
  });

  const loadAttempt = useCallback(async (): Promise<void> => {
    const res = await fetchRetry("/api/quiz/attempt", { cache: "no-store" });
    if (res.status === 401) {
      // Signed out: show the inline sign-in gate. No SSO bounce, no cached
      // code — the session cookie is the only session state now.
      setPhase("signin");
      setLoading(false);
      return;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      // 409 no_active_quiz: signed in but the section has no quiz yet.
      if (res.status === 409) {
        setState(null);
        setPhase("quiz");
        setLoading(false);
        setToast(ERROR_MESSAGES[body.error ?? ""] ?? ERROR_MESSAGES.server_error);
        return;
      }
      setToast(ERROR_MESSAGES.server_error);
      setLoading(false);
      return;
    }
    const data = (await res.json()) as AttemptState;
    if (loadedQuiz.current !== null && loadedQuiz.current !== data.module.quiz_number) {
      setMovedTo(data.module.quiz_number);
    }
    loadedQuiz.current = data.module.quiz_number;
    setState(data);
    setPhase("quiz");
    setLoading(false);
  }, [setToast]);

  useEffect(() => {
    void loadAttempt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <div className="card">
        <p className="muted">Loading…</p>
      </div>
    );
  }

  if (phase === "signin") {
    return (
      <>
        <h1>Practice quiz</h1>
        <p className="muted" style={{ marginBottom: 20 }}>
          Closed-book practice with instant feedback. Sign in to see your
          section&apos;s current quiz.
        </p>
        <SignInCard
          onSignedIn={() => {
            setLoading(true);
            void loadAttempt();
          }}
        />
      </>
    );
  }

  return (
    <>
      {toast && <Toast notice={toast} onClose={clearToast} />}
      {nudge && (
        <CheckinNudge
          message="Week's practice complete — nice work. Got 30 seconds? Tell your instructor how it's going."
          onDismiss={() => setNudge(false)}
        />
      )}
      {movedTo !== null && (
        <div className="banner" role="alert">
          Your section moved to Quiz {movedTo}.{" "}
          <button className="secondary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      )}
      {state ? (
        <QuizRunner state={state} setState={setState} setToast={setToast} notify={notify} />
      ) : (
        <div className="card">
          <h1>No quiz open yet</h1>
          <p className="muted">
            You&apos;re signed in, but your section doesn&apos;t have a quiz open yet —
            your first quiz opens at class time. Once a quiz opens, it stays open
            all week for practice.
          </p>
        </div>
      )}
    </>
  );
}
