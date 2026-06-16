"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PromptView from "./PromptView";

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
  week: { week_number: number; label: string };
}

type Answer = { answer_text: string; selected_choice: string };

const ERROR_MESSAGES: Record<string, string> = {
  invalid_code: "That code isn't valid. Check it and try again.",
  wrong_week: "This code isn't for this week.",
  not_open: "This week isn't open yet.",
  invalid_week: "This link is invalid.",
  read_only: "This week is closed — your answers are read-only.",
  locked: "Your answers are submitted and locked.",
  not_submitted: "Submit your quiz first.",
  server_error: "Something went wrong. Please try again.",
};

const SHORT_WARN = 10;

export default function StudentApp({ week }: { week: number }) {
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState<"entry" | "quiz" | "review">("entry");
  const [state, setState] = useState<AttemptState | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [entryCode, setEntryCode] = useState("");
  const [entryError, setEntryError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Best-effort, cosmetic dev-tools deterrents (browsers can't truly block).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (
        e.key === "F12" ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c"].includes(k))
      ) {
        e.preventDefault();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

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
        week={week}
        code={entryCode}
        setCode={setEntryCode}
        error={entryError}
        onSubmit={async () => {
          setEntryError(null);
          const res = await fetch("/api/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ week, code: entryCode }),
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
      week={week}
      phase={phase}
      state={state}
      answers={answers}
      setAnswers={setAnswers}
      setToast={setToast}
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
      clearToast={() => setToast(null)}
    />
  );
}

// ---------------------------------------------------------------------------
function EntryScreen({
  week,
  code,
  setCode,
  error,
  onSubmit,
}: {
  week: number;
  code: string;
  setCode: (s: string) => void;
  error: string | null;
  onSubmit: () => void;
}) {
  return (
    <div className="card">
      <h1>DSO 576 Practice Quiz — Week {week}</h1>
      <p className="muted">
        Closed-book practice. Enter your access code to begin. Completing the
        required questions is your homework for the week.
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
  week,
  phase,
  state,
  answers,
  setAnswers,
  setToast,
  onSubmitted,
  onPracticeAdded,
  toast,
  clearToast,
}: {
  week: number;
  phase: "quiz" | "review";
  state: AttemptState;
  answers: Record<string, Answer>;
  setAnswers: React.Dispatch<React.SetStateAction<Record<string, Answer>>>;
  setToast: (s: string | null) => void;
  onSubmitted: () => void;
  onPracticeAdded: (q: ClientQuestion) => void;
  toast: string | null;
  clearToast: () => void;
}) {
  const graded = state.questions
    .filter((q) => !q.is_practice)
    .sort((a, b) => a.order_index - b.order_index);
  const practice = state.questions
    .filter((q) => q.is_practice)
    .sort((a, b) => a.order_index - b.order_index);

  const [idx, setIdx] = useState(0);
  const [saveInd, setSaveInd] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [practiceLoading, setPracticeLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);

  const isAnswered = (q: ClientQuestion): boolean => {
    const a = answers[q.id];
    if (!a) return false;
    return q.type === "mcq"
      ? a.selected_choice.length > 0
      : a.answer_text.trim().length >= 1;
  };
  const answeredCount = graded.filter(isAnswered).length;
  const allAnswered = answeredCount >= state.required_count;

  const saveResponse = useCallback(
    async (q: ClientQuestion, value: Answer) => {
      setSaveInd("Saving…");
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
        setSaveInd("Saved ✓");
      } catch {
        setSaveInd("");
        setToast("Couldn't save — check your connection. Your answer is kept locally.");
      }
    },
    [setToast]
  );

  const onChange = (q: ClientQuestion, value: Answer, immediate = false) => {
    setAnswers((prev) => ({ ...prev, [q.id]: value }));
    if (timer.current) clearTimeout(timer.current);
    if (immediate) {
      saveResponse(q, value);
    } else {
      setSaveInd("Saving…");
      timer.current = setTimeout(() => saveResponse(q, value), 800);
    }
  };

  const flush = (q: ClientQuestion) => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const v = answers[q.id];
    if (v) saveResponse(q, v);
  };

  // ---- REVIEW (post-submit or read-only) ----------------------------------
  if (phase === "review") {
    return (
      <>
        {toast && <Toast msg={toast} onClose={clearToast} />}
        <div className="card">
          <h1>{state.week.label}</h1>
          {state.is_submitted ? (
            <div className="banner">
              ✅ Submitted. Your graded answers are locked. Correct answers are
              not shown here — they arrive in your weekly feedback email.
            </div>
          ) : (
            <div className="banner">
              This week is closed. Your answers are read-only.
            </div>
          )}
          <div className="row">
            <button onClick={() => (window.location.href = "/api/download")}>
              Download my Q&amp;A (Markdown)
            </button>
            <span className="muted small">
              Answered {answeredCount} / {state.required_count}
            </span>
          </div>
        </div>

        {graded.map((q, i) => (
          <ReadOnlyCard key={q.id} q={q} n={i + 1} answer={answers[q.id]} />
        ))}

        {state.is_submitted && !state.read_only && (
          <div className="card">
            <h2>Practice more (not graded)</h2>
            <p className="muted small">
              Optional extra questions from this week&apos;s bank. These are not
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
                />
              </div>
            ))}
            <div className="saveind">{saveInd}</div>
            {exhausted ? (
              <p className="muted">No more questions this week — nice work.</p>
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

  return (
    <>
      {toast && <Toast msg={toast} onClose={clearToast} />}
      <div className="card">
        <div className="spread">
          <h1 style={{ fontSize: "1.3rem" }}>Week {week} Practice Quiz</h1>
          <span className="muted small">
            Question {idx + 1} of {graded.length}
          </span>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <div className="progressbar">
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
      </div>

      <div className="card">
        <div className="spread" style={{ marginBottom: 12 }}>
          <span className="pill">
            {q.type === "mcq" ? "Multiple choice" : "Short answer"}
          </span>
          <span className="saveind">{saveInd}</span>
        </div>

        <QuestionBody
          q={q}
          value={value}
          readOnly={false}
          onChange={(v) => onChange(q, v)}
          onBlur={() => flush(q)}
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
              onClick={() => {
                flush(q);
                setIdx((i) => Math.max(0, i - 1));
              }}
            >
              ← Prev
            </button>
            <button
              className="secondary"
              disabled={idx === graded.length - 1}
              onClick={() => {
                flush(q);
                setIdx((i) => Math.min(graded.length - 1, i + 1));
              }}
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
              flush(q);
              setSubmitting(true);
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
// Question content + answer input. Anti-cheat handlers live on the .qcontent
// container only; the answer field below stays fully usable (except paste, which
// is deliberately blocked to discourage pasting AI output back in).
function QuestionBody({
  q,
  value,
  readOnly,
  onChange,
  onBlur,
}: {
  q: ClientQuestion;
  value: Answer;
  readOnly: boolean;
  onChange: (v: Answer) => void;
  onBlur?: () => void;
}) {
  const block = (e: React.SyntheticEvent) => e.preventDefault();
  return (
    <div>
      <div
        className="qcontent"
        onContextMenu={block}
        onCopy={block}
        onCut={block}
        onDragStart={block}
      >
        <PromptView text={q.prompt} />
      </div>

      {q.type === "mcq" ? (
        <div>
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
      ) : (
        <textarea
          value={value.answer_text}
          readOnly={readOnly}
          placeholder="Type your answer here…"
          onPaste={(e) => e.preventDefault()}
          onChange={(e) => onChange({ ...value, answer_text: e.target.value })}
          onBlur={onBlur}
        />
      )}
    </div>
  );
}

function ReadOnlyCard({
  q,
  n,
  answer,
}: {
  q: ClientQuestion;
  n: number;
  answer?: Answer;
}) {
  const block = (e: React.SyntheticEvent) => e.preventDefault();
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
      <div
        className="qcontent"
        onContextMenu={block}
        onCopy={block}
        onCut={block}
        onDragStart={block}
      >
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
          <p style={{ whiteSpace: "pre-wrap" }}>
            {answer?.answer_text?.trim() ? (
              answer.answer_text
            ) : (
              <span className="muted">(not answered)</span>
            )}
          </p>
        </>
      )}
    </div>
  );
}

function Toast({ msg, onClose }: { msg: string; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 5000);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <div className="toast" onClick={onClose} role="alert">
      {msg}
    </div>
  );
}
