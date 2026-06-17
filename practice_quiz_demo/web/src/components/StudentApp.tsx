"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PromptView from "./PromptView";
import CodeAnswer from "./CodeAnswer";
import InputsBox from "./InputsBox";

// ---- Types mirroring the /api/attempt payload (client-safe; NO keys) --------
interface Choice {
  id: string;
  text: string;
}
interface ClientQuestion {
  id: string;
  type: "short_answer" | "mcq";
  prompt: string;
  choices: Choice[] | null;
  slot_index: number | null;
  order_index: number;
  is_practice: boolean;
  is_coding: boolean;
  inputs_md: string | null;
}
interface ClientResponse {
  question_id: string;
  answer_text: string | null;
  selected_choice: string | null;
}
interface AttemptState {
  is_submitted: boolean;
  questions: ClientQuestion[];
  responses: ClientResponse[];
  answered: number;
  required_count: number;
  read_only: boolean;
  module: { slug: string; label: string };
}

type Answer = { answer_text: string; selected_choice: string };

// Toast variants: red for real errors, amber for closed-book "heads-up" notices.
type Notice = { msg: string; kind: "error" | "notice" };

const ERROR_MESSAGES: Record<string, string> = {
  invalid_code: "That code isn't valid. Check it and try again.",
  wrong_module: "This code isn't for this module.",
  not_open: "This module isn't open yet.",
  invalid_module: "This link is invalid.",
  read_only: "This module is closed — your answers are read-only.",
  locked: "Your answers are submitted and locked.",
  not_submitted: "Submit your quiz first.",
  bad_choice: "That answer choice isn't valid. Please pick one of the options.",
  bad_request: "Something went wrong with that request. Please try again.",
  server_error: "Something went wrong. Please try again.",
};

const SHORT_WARN = 10;

// Messages shown when a student attempts a blocked (closed-book) action. The
// point is habit-building, so we explain WHY rather than fail silently.
const BLOCK_MESSAGES = {
  copy: "Copying is disabled — treat this like an in-person interview. Read it and reason it out; don't hand it to an AI.",
  cut: "Cutting is disabled — this is a closed-book exercise.",
  contextmenu: "Right-click is disabled here — closed-book by design.",
  drag: "Dragging text is disabled — closed-book by design.",
  paste: "Pasting is disabled by design — type out your own response.",
  pasteCode:
    "Pasting is disabled — you can copy your draft OUT to test on your computer, but retype any fixes here so you understand every line.",
  devtools:
    "Developer tools are discouraged — this is a closed-book exercise. Reason it out yourself.",
};

// Build the copy/cut/right-click/drag handlers for question content. Each blocks
// the action AND surfaces a short explanation via `notify`.
function blockHandlers(notify: (m: string) => void) {
  return {
    onContextMenu: (e: React.SyntheticEvent) => {
      e.preventDefault();
      notify(BLOCK_MESSAGES.contextmenu);
    },
    onCopy: (e: React.SyntheticEvent) => {
      e.preventDefault();
      notify(BLOCK_MESSAGES.copy);
    },
    onCut: (e: React.SyntheticEvent) => {
      e.preventDefault();
      notify(BLOCK_MESSAGES.cut);
    },
    onDragStart: (e: React.SyntheticEvent) => {
      e.preventDefault();
      notify(BLOCK_MESSAGES.drag);
    },
  };
}

export default function StudentApp({ moduleSlug }: { moduleSlug: string }) {
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState<"entry" | "quiz" | "review">("entry");
  const [state, setState] = useState<AttemptState | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [entryCode, setEntryCode] = useState("");
  const [entryError, setEntryError] = useState<string | null>(null);
  const [toast, setToastState] = useState<Notice | null>(null);
  // Red error toast vs amber closed-book "heads-up" notice.
  const setToast = useCallback(
    (msg: string) => setToastState({ msg, kind: "error" }),
    []
  );
  const notify = useCallback(
    (msg: string) => setToastState({ msg, kind: "notice" }),
    []
  );
  const clearToast = useCallback(() => setToastState(null), []);

  // Keyboard deterrents (PRD §11). Copying/cutting is allowed inside answer
  // fields (so students can copy their own draft OUT to test) but blocked over
  // question content; pasting is always blocked during the quiz (retype it);
  // dev-tools shortcuts are best-effort/cosmetic. Each shows an amber notice.
  useEffect(() => {
    const inAnswerField = () => {
      const el = document.activeElement as HTMLElement | null;
      return !!el && el.tagName === "TEXTAREA";
    };
    const inCodeEditor = () => {
      const el = document.activeElement as HTMLElement | null;
      return !!el && !!el.closest?.(".code-answer");
    };
    const selectionInInputs = () => {
      const sel = window.getSelection();
      let node = sel?.anchorNode as Node | null;
      if (node && node.nodeType === 3) node = node.parentElement;
      return !!(node && (node as Element).closest?.(".inputs-box"));
    };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (
        e.key === "F12" ||
        (mod && e.shiftKey && ["i", "j", "c"].includes(k))
      ) {
        e.preventDefault();
        notify(BLOCK_MESSAGES.devtools);
        return;
      }
      if (phase === "entry") return; // don't touch the access-code field
      if (mod && !e.shiftKey && !e.altKey) {
        if (k === "c" || k === "x") {
          // Allow copying/cutting the student's own answer, or the inputs box.
          if (inAnswerField() || selectionInInputs()) return;
          e.preventDefault();
          notify(k === "c" ? BLOCK_MESSAGES.copy : BLOCK_MESSAGES.cut);
        } else if (k === "v") {
          e.preventDefault();
          notify(inCodeEditor() ? BLOCK_MESSAGES.pasteCode : BLOCK_MESSAGES.paste);
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [phase, notify]);

  const buildAnswers = (resp: ClientResponse[]): Record<string, Answer> => {
    const m: Record<string, Answer> = {};
    for (const r of resp) {
      m[r.question_id] = {
        answer_text: r.answer_text ?? "",
        selected_choice: r.selected_choice ?? "",
      };
    }
    return m;
  };

  const loadAttempt = useCallback(async () => {
    const res = await fetch("/api/attempt", { cache: "no-store" });
    if (res.status === 401) {
      setPhase("entry");
      setLoading(false);
      return;
    }
    if (!res.ok) {
      setToast(ERROR_MESSAGES.server_error);
      setLoading(false);
      return;
    }
    const data = (await res.json()) as AttemptState;
    setState(data);
    setAnswers(buildAnswers(data.responses));
    setPhase(data.is_submitted || data.read_only ? "review" : "quiz");
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAttempt();
  }, [loadAttempt]);

  if (loading) {
    return (
      <div className="card">
        <p className="muted">Loading…</p>
      </div>
    );
  }

  if (phase === "entry") {
    return (
      <EntryScreen
        moduleSlug={moduleSlug}
        code={entryCode}
        setCode={setEntryCode}
        error={entryError}
        onSubmit={async () => {
          setEntryError(null);
          const res = await fetch("/api/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ module: moduleSlug, code: entryCode }),
          });
          if (res.ok) {
            setLoading(true);
            await loadAttempt();
          } else {
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            setEntryError(ERROR_MESSAGES[body.error ?? ""] ?? ERROR_MESSAGES.server_error);
          }
        }}
      />
    );
  }

  if (!state) return null;

  return (
    <QuizScreen
      phase={phase}
      state={state}
      answers={answers}
      setAnswers={setAnswers}
      setToast={setToast}
      notify={notify}
      onSubmitted={async () => {
        setLoading(true);
        await loadAttempt();
      }}
      onPracticeAdded={(q) =>
        setState((prev) =>
          prev ? { ...prev, questions: [...prev.questions, q] } : prev
        )
      }
      toast={toast}
      clearToast={clearToast}
    />
  );
}

// ---------------------------------------------------------------------------
function EntryScreen({
  moduleSlug,
  code,
  setCode,
  error,
  onSubmit,
}: {
  moduleSlug: string;
  code: string;
  setCode: (s: string) => void;
  error: string | null;
  onSubmit: () => void;
}) {
  return (
    <div className="card">
      <h1>DSO 576 Practice Quiz — {moduleSlug}</h1>
      <p className="muted">
        Closed-book practice. Enter your access code to begin. Completing the
        required questions is your homework for this module.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <label htmlFor="code">Access code</label>
        <input
          id="code"
          type="text"
          value={code}
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="e.g. K7P2QW9D"
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        {error && <p className="error small" style={{ marginTop: 8 }}>{error}</p>}
        <div style={{ marginTop: 16 }}>
          <button type="submit" disabled={code.trim().length === 0}>
            Start
          </button>
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------
function QuizScreen({
  phase,
  state,
  answers,
  setAnswers,
  setToast,
  notify,
  onSubmitted,
  onPracticeAdded,
  toast,
  clearToast,
}: {
  phase: "quiz" | "review";
  state: AttemptState;
  answers: Record<string, Answer>;
  setAnswers: React.Dispatch<React.SetStateAction<Record<string, Answer>>>;
  setToast: (s: string) => void;
  notify: (s: string) => void;
  onSubmitted: () => void;
  onPracticeAdded: (q: ClientQuestion) => void;
  toast: Notice | null;
  clearToast: () => void;
}) {
  const graded = state.questions
    .filter((q) => !q.is_practice)
    .sort((a, b) => a.order_index - b.order_index);
  const practice = state.questions
    .filter((q) => q.is_practice)
    .sort((a, b) => a.order_index - b.order_index);

  type SaveStatus = "idle" | "saving" | "saved" | "error";

  const isAnswered = useCallback(
    (q: ClientQuestion): boolean => {
      const a = answers[q.id];
      if (!a) return false;
      return q.type === "mcq"
        ? a.selected_choice.length > 0
        : a.answer_text.trim().length >= 1;
    },
    [answers]
  );

  // A5: land on the first UNANSWERED graded question (instead of always 0).
  const firstUnanswered = graded.findIndex((q) => !isAnswered(q));
  const [idx, setIdx] = useState(firstUnanswered >= 0 ? firstUnanswered : 0);

  // A3: per-question save status keyed by question id.
  const [saveStatus, setSaveStatus] = useState<Record<string, SaveStatus>>({});
  const setStatus = (qid: string, s: SaveStatus) =>
    setSaveStatus((prev) => ({ ...prev, [qid]: s }));

  // Debounce timer + the question/value it is pending for, so a page-hide
  // handler can synchronously flush whatever is queued (A2).
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ q: ClientQuestion; value: Answer } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [practiceLoading, setPracticeLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);

  const answeredCount = graded.filter(isAnswered).length;
  const allAnswered = answeredCount >= state.required_count;

  const saveResponse = useCallback(
    async (q: ClientQuestion, value: Answer): Promise<boolean> => {
      setStatus(q.id, "saving");
      try {
        const res = await fetch("/api/response", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question_id: q.id,
            answer_text: q.type === "short_answer" ? value.answer_text : null,
            selected_choice: q.type === "mcq" ? value.selected_choice : null,
          }),
        });
        if (!res.ok) throw new Error("save failed");
        setStatus(q.id, "saved");
        return true;
      } catch {
        setStatus(q.id, "error");
        return false;
      }
    },
    []
  );

  // A1: MCQ (discrete) saves IMMEDIATELY; short_answer typing stays debounced.
  const onChange = (q: ClientQuestion, value: Answer) => {
    setAnswers((prev) => ({ ...prev, [q.id]: value }));
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    // If a DIFFERENT question has a queued debounce (possible when multiple
    // practice cards are mounted at once), flush it before we reuse the shared
    // timer/pending slot — otherwise its last edit would be silently dropped.
    const queued = pending.current;
    if (queued && queued.q.id !== q.id) {
      pending.current = null;
      saveResponse(queued.q, queued.value);
    }
    if (q.type === "mcq") {
      pending.current = null;
      saveResponse(q, value);
    } else {
      pending.current = { q, value };
      setStatus(q.id, "saving");
      timer.current = setTimeout(() => {
        pending.current = null;
        saveResponse(q, value);
      }, 800);
    }
  };

  // Flush the pending debounce for a question (on blur / navigation / submit).
  // IMPORTANT: only save when there is an actual queued debounce for THIS
  // question. If nothing is pending, the value was already saved (immediate MCQ
  // save, or an earlier debounce/flush), so re-saving here would race with that
  // save and could overwrite it with a stale closure value — the cause of
  // "answers don't save when answering out of order".
  const flush = useCallback(
    async (q: ClientQuestion): Promise<boolean> => {
      const p = pending.current;
      if (!p || p.q.id !== q.id) return true; // nothing pending for this question
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      pending.current = null;
      return saveResponse(p.q, p.value);
    },
    [saveResponse]
  );

  // Retry a FAILED save: re-send the current answer from state (a failed save
  // already cleared `pending`, so flush() would be a no-op here).
  const retry = useCallback(
    (q: ClientQuestion): void => {
      const value = answers[q.id];
      if (value) void saveResponse(q, value);
    },
    [answers, saveResponse]
  );

  // A2: flush any pending save when the page is hidden / unloaded. Best-effort:
  // sendBeacon survives unload; a normal flush covers the visibility case.
  useEffect(() => {
    const flushPending = (beacon: boolean) => {
      const p = pending.current;
      if (!p) return;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      const body = JSON.stringify({
        question_id: p.q.id,
        answer_text: p.q.type === "short_answer" ? p.value.answer_text : null,
        selected_choice: p.q.type === "mcq" ? p.value.selected_choice : null,
      });
      pending.current = null;
      if (beacon && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon(
          "/api/response",
          new Blob([body], { type: "application/json" })
        );
      } else {
        void fetch("/api/response", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        });
      }
    };
    const onBeforeUnload = () => flushPending(true);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushPending(true);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // A7: download via fetch -> blob -> temporary anchor, so a non-OK response
  // surfaces a toast and keeps the student on the review screen.
  const downloadQA = useCallback(async () => {
    try {
      const res = await fetch("/api/download");
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setToast(ERROR_MESSAGES[body.error ?? ""] ?? ERROR_MESSAGES.server_error);
        return;
      }
      const blob = await res.blob();
      // Parse filename from Content-Disposition; fall back to <slug>.md.
      const cd = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="?([^"]+)"?/i.exec(cd);
      const filename = match ? match[1] : `${state.module.slug}.md`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setToast(ERROR_MESSAGES.server_error);
    }
  }, [setToast, state.module.slug]);

  // ---- REVIEW (post-submit or read-only) ----------------------------------
  if (phase === "review") {
    return (
      <>
        {toast && <Toast notice={toast} onClose={clearToast} />}
        <div className="card">
          <h1>{state.module.label}</h1>
          {state.is_submitted ? (
            <div className="banner">
              ✅ Submitted. Your graded answers are locked. Correct answers are
              not shown here — they arrive in your feedback email.
            </div>
          ) : (
            <div className="banner">
              This module is closed. Your answers are read-only.
            </div>
          )}
          <div className="row">
            <button onClick={downloadQA}>
              Download my Q&amp;A (Markdown)
            </button>
            <span className="muted small">
              Answered {answeredCount} / {state.required_count}
            </span>
          </div>
          {state.read_only && !state.is_submitted && (
            <p className="muted small" style={{ marginTop: 8 }}>
              This module closed before you submitted, so your answers were never
              finalized — that&apos;s why the count above may be below{" "}
              {state.required_count}.
            </p>
          )}
        </div>

        {graded.map((q, i) => (
          <ReadOnlyCard
            key={q.id}
            q={q}
            n={i + 1}
            answer={answers[q.id]}
            notify={notify}
          />
        ))}

        {state.is_submitted && !state.read_only && (
          <div className="card">
            <h2>Practice more (not graded)</h2>
            <p className="muted small">
              Optional extra questions from this module&apos;s bank. These are not
              graded and correct answers stay hidden.
            </p>
            {practice.map((q, i) => (
              <div key={q.id} style={{ marginTop: 16 }}>
                <span className="pill">Extra practice #{i + 1}</span>
                <QuestionBody
                  q={q}
                  value={answers[q.id] ?? { answer_text: "", selected_choice: "" }}
                  readOnly={false}
                  onChange={(v) => onChange(q, v)}
                  onBlur={() => flush(q)}
                  notify={notify}
                />
                <SaveIndicator
                  status={saveStatus[q.id] ?? "idle"}
                  onRetry={() => retry(q)}
                />
              </div>
            ))}
            {exhausted ? (
              <p className="muted">No more questions in this module — nice work.</p>
            ) : (
              <button
                className="secondary"
                disabled={practiceLoading}
                onClick={async () => {
                  setPracticeLoading(true);
                  try {
                    const res = await fetch("/api/practice-more", { method: "POST" });
                    const body = (await res.json()) as {
                      question: ClientQuestion | null;
                      exhausted?: boolean;
                    };
                    if (body.exhausted || !body.question) setExhausted(true);
                    else onPracticeAdded(body.question);
                  } catch {
                    setToast("Couldn't load another question. Try again.");
                  } finally {
                    setPracticeLoading(false);
                  }
                }}
              >
                {practiceLoading ? "Loading…" : "Get a practice question"}
              </button>
            )}
          </div>
        )}
      </>
    );
  }

  // ---- QUIZ (one question at a time) --------------------------------------
  const q = graded[idx];
  const value = answers[q.id] ?? { answer_text: "", selected_choice: "" };

  // Flush the current question, then jump to another index (A6 navigator + nav).
  const goTo = async (target: number) => {
    await flush(q);
    setIdx(Math.max(0, Math.min(graded.length - 1, target)));
  };

  return (
    <>
      {toast && <Toast notice={toast} onClose={clearToast} />}
      <div className="card">
        <div className="spread">
          <h1 style={{ fontSize: "1.3rem" }}>{state.module.label}</h1>
          <span className="muted small">
            Question {idx + 1} of {graded.length}
          </span>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <div
            className="progressbar"
            role="progressbar"
            aria-label="Questions answered"
            aria-valuenow={answeredCount}
            aria-valuemin={0}
            aria-valuemax={state.required_count}
          >
            <span
              style={{
                width: `${(answeredCount / Math.max(1, state.required_count)) * 100}%`,
              }}
            />
          </div>
          <span className="small muted">
            {answeredCount} / {state.required_count} answered
          </span>
        </div>

        {/* A6: question navigator — jump to any question; shows what's left. */}
        <div className="qnav" role="group" aria-label="Question navigator">
          {graded.map((gq, i) => {
            const done = isAnswered(gq);
            return (
              <button
                key={gq.id}
                className={`qnav-chip${done ? " answered" : ""}${
                  i === idx ? " current" : ""
                }`}
                aria-current={i === idx ? "true" : undefined}
                aria-label={`Question ${i + 1}${
                  done ? ", answered" : ", not answered"
                }${i === idx ? ", current" : ""}`}
                onClick={() => goTo(i)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>

      <div className="card">
        <div className="spread" style={{ marginBottom: 12 }}>
          <span className="pill">
            {q.type === "mcq" ? "Multiple choice" : "Short answer"}
          </span>
          <SaveIndicator
            status={saveStatus[q.id] ?? "idle"}
            onRetry={() => retry(q)}
          />
        </div>

        <QuestionBody
          q={q}
          value={value}
          readOnly={false}
          onChange={(v) => onChange(q, v)}
          onBlur={() => flush(q)}
          notify={notify}
        />

        {q.type === "short_answer" &&
          value.answer_text.trim().length > 0 &&
          value.answer_text.trim().length < SHORT_WARN && (
            <p className="small muted">
              That&apos;s quite short — it still counts, but consider explaining
              your reasoning.
            </p>
          )}

        <div className="spread" style={{ marginTop: 20 }}>
          <div className="row">
            <button
              className="secondary"
              disabled={idx === 0}
              onClick={() => goTo(idx - 1)}
            >
              ← Prev
            </button>
            <button
              className="secondary"
              disabled={idx === graded.length - 1}
              onClick={() => goTo(idx + 1)}
            >
              Next →
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="spread">
          <div>
            <h2 style={{ marginBottom: 4 }}>Submit (locks all answers)</h2>
            <p className="muted small" style={{ margin: 0 }}>
              {allAnswered
                ? "All questions answered. Submitting makes them read-only and enables download."
                : `Answer all ${state.required_count} questions to submit (${answeredCount} done).`}
            </p>
          </div>
          <button
            disabled={!allAnswered || submitting}
            onClick={async () => {
              setSubmitting(true);
              // A4: flush the current question first; if its save fails, show a
              // clear error and do NOT submit (the server gate would reject it).
              const saved = await flush(q);
              if (!saved) {
                setToast(
                  "Couldn't save your latest answer, so submit was cancelled. Use Retry, then submit again."
                );
                setSubmitting(false);
                return;
              }
              try {
                const res = await fetch("/api/submit", { method: "POST" });
                if (res.ok) {
                  onSubmitted();
                } else {
                  const b = (await res.json().catch(() => ({}))) as { error?: string };
                  setToast(ERROR_MESSAGES[b.error ?? ""] ?? ERROR_MESSAGES.server_error);
                  setSubmitting(false);
                }
              } catch {
                setToast(ERROR_MESSAGES.server_error);
                setSubmitting(false);
              }
            }}
          >
            {submitting ? "Submitting…" : "Submit"}
          </button>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Per-question save status (A3/B6). "error" is sticky with a Retry affordance
// (A4) rather than auto-dismissing. aria-live="polite" announces updates.
function SaveIndicator({
  status,
  onRetry,
}: {
  status: "idle" | "saving" | "saved" | "error";
  onRetry: () => void;
}) {
  if (status === "error") {
    return (
      <span className="saveind error" role="alert" aria-live="assertive">
        Couldn&apos;t save —{" "}
        <button
          type="button"
          className="secondary"
          style={{ padding: "2px 8px", fontSize: "0.8rem" }}
          onClick={onRetry}
        >
          Retry
        </button>
      </span>
    );
  }
  const label =
    status === "saving" ? "Saving…" : status === "saved" ? "Saved ✓" : "";
  return (
    <span className="saveind" aria-live="polite">
      {label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Question content + answer input. Anti-cheat handlers live on the .qcontent
// container only; the answer field below stays fully usable (except paste, which
// is deliberately blocked to discourage pasting AI output back in).
function QuestionBody({
  q,
  value,
  readOnly,
  onChange,
  onBlur,
  notify,
}: {
  q: ClientQuestion;
  value: Answer;
  readOnly: boolean;
  onChange: (v: Answer) => void;
  onBlur?: () => void;
  notify: (m: string) => void;
}) {
  const promptId = `prompt-${q.id}`;
  return (
    <div>
      <div id={promptId} className="qcontent" {...blockHandlers(notify)}>
        <PromptView text={q.prompt} />
      </div>

      {q.type === "mcq" ? (
        // B1: group the radios with a concise name + the prompt as description
        // (referencing the full rendered prompt as the *name* is very verbose).
        <div role="radiogroup" aria-label="Answer options" aria-describedby={promptId}>
          {(q.choices ?? []).map((c) => {
            const selected = value.selected_choice === c.id;
            return (
              <label
                key={c.id}
                className={`choice${selected ? " selected" : ""}`}
              >
                <input
                  type="radio"
                  name={`q-${q.id}`}
                  checked={selected}
                  disabled={readOnly}
                  onChange={() =>
                    onChange({ ...value, selected_choice: c.id })
                  }
                />
                <span>
                  <strong>({c.id})</strong> {c.text}
                </span>
              </label>
            );
          })}
        </div>
      ) : q.is_coding ? (
        // R2 coding problem: copyable inputs + Python code editor + guidance.
        <>
          {q.inputs_md && <InputsBox md={q.inputs_md} />}
          {!readOnly && (
            <p className="run-local-note">
              ✍️ Treat this like a whiteboard interview. Think it through (writing
              it out by hand helps it stick), then draft your code here. You can{" "}
              <strong>copy the inputs</strong> above — and{" "}
              <strong>copy your own draft out</strong> — to run on your computer.
              Pasting back in is disabled: retype any fixes so you understand
              every line.
            </p>
          )}
          <CodeAnswer
            value={value.answer_text}
            readOnly={readOnly}
            onChange={(code) => onChange({ ...value, answer_text: code })}
            onBlur={onBlur}
            onPasteBlocked={() => notify(BLOCK_MESSAGES.pasteCode)}
          />
        </>
      ) : (
        <>
          <textarea
            value={value.answer_text}
            readOnly={readOnly}
            placeholder="Type your answer here…"
            aria-label="Your answer"
            aria-describedby={promptId}
            onPaste={(e) => {
              e.preventDefault();
              notify(BLOCK_MESSAGES.paste);
            }}
            onChange={(e) => onChange({ ...value, answer_text: e.target.value })}
            onBlur={onBlur}
          />
          {!readOnly && (
            // A9: pasting is intentionally disabled — make that explicit so it
            // doesn't read as a bug.
            <p className="paste-hint">
              Pasting is disabled here — type your own answer.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function ReadOnlyCard({
  q,
  n,
  answer,
  notify,
}: {
  q: ClientQuestion;
  n: number;
  answer?: Answer;
  notify: (m: string) => void;
}) {
  const picked =
    q.type === "mcq" && answer?.selected_choice
      ? (q.choices ?? []).find((c) => c.id === answer.selected_choice)
      : undefined;
  return (
    <div className="card">
      <div className="spread" style={{ marginBottom: 8 }}>
        <span className="pill">
          {n}. {q.type === "mcq" ? "Multiple choice" : "Short answer"}
        </span>
      </div>
      <div className="qcontent" {...blockHandlers(notify)}>
        <PromptView text={q.prompt} />
      </div>
      {q.type === "mcq" ? (
        <p>
          <span className="muted small">Your choice: </span>
          {picked ? (
            <span>
              <strong>({picked.id})</strong> {picked.text}
            </span>
          ) : (
            <span className="muted">(not answered)</span>
          )}
        </p>
      ) : (
        <>
          <p className="muted small" style={{ marginBottom: 4 }}>
            Your answer:
          </p>
          {answer?.answer_text?.trim() ? (
            q.is_coding ? (
              <CodeAnswer
                value={answer.answer_text}
                readOnly
                onChange={() => {}}
              />
            ) : (
              <p style={{ whiteSpace: "pre-wrap" }}>{answer.answer_text}</p>
            )
          ) : (
            <p className="muted">(not answered)</p>
          )}
        </>
      )}
    </div>
  );
}

function Toast({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 5000);
    return () => clearTimeout(t);
  }, [onClose, notice]);
  return (
    <div
      className={`toast ${notice.kind}`}
      onClick={onClose}
      role={notice.kind === "error" ? "alert" : "status"}
    >
      {notice.msg}
    </div>
  );
}
