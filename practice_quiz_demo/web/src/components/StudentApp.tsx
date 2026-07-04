"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PromptView from "./PromptView";
import CodeAnswer from "./CodeAnswer";
import InputsBox from "./InputsBox";
import { generateMorePrompt, GENERATE_MORE_STEPS } from "@/data/generate-more-prompt";
import { buildDownloadMarkdown, renderRevealItem, slugifyName } from "@/lib/download";
import { fetchRetry } from "@/lib/clientFetch";
import { quizHeading } from "@/lib/quizzes";
import { trySilentSSO, stripSsoNoneParam, clearSsoTried } from "@/lib/sso";
import { maskCode } from "@/lib/maskCode";

// ---- Types mirroring /api/attempt (client-safe) ---------------------------
interface Choice {
  id: string;
  text: string;
}
interface ClientQuestion {
  id: string;
  type: "short_answer" | "mcq";
  prompt: string;
  choices: Choice[] | null;
  order_index: number;
  is_homework: boolean;
  is_coding: boolean;
  inputs_md: string | null;
  min_answer_chars: number;
}
type EvalStatus = "none" | "pending" | "done" | "failed";
interface ItemReveal {
  is_correct: boolean | null;
  correct_choice: string | null;
  explanation: string | null;
  choice_explanations: Record<string, string> | null;
  ideal_answer: string | null;
  ai_evaluation: { feedback_markdown?: string } | null;
  eval_status: EvalStatus;
}
interface ClientItem {
  question: ClientQuestion;
  answer_text: string | null;
  selected_choice: string | null;
  is_committed: boolean;
  reveal: ItemReveal | null;
}
interface ClientModule {
  slug: string;
  label: string;
  description: string | null;
  quiz_number: number;
  required_count: number;
}
interface AttemptState {
  student_name: string;
  section_id: string | null;
  module: ClientModule;
  items: ClientItem[];
  homework_committed: number;
  pool_committed: number;
  pool_size: number;
}

type Notice = { msg: string; kind: "error" | "notice" };
// Result of an /api/attempt probe: "unauth" (401) is the ONLY state that should
// trigger a silent cross-app SSO bounce; "noquiz" (409) is authenticated.
type LoadResult = "authed" | "unauth" | "noquiz" | "error";

const CODE_KEY = "pq_code";

const ERROR_MESSAGES: Record<string, string> = {
  invalid_code: "That code isn't valid. Check it and try again.",
  no_active_quiz: "No quiz is open for you yet. Check back at class time.",
  no_answer: "Answer the question before committing.",
  locked: "This question is already committed — its answer is final.",
  bad_request: "Something went wrong with that request. Please try again.",
  server_error: "Something went wrong. Please try again.",
};

const SECTION_LABEL: Record<string, string> = {
  mon_wed: "Mon/Wed",
  tue_thu: "Tue/Thu",
  debug: "Debug",
};

const BLOCK_MESSAGES = {
  copy: "Copying is disabled — treat this like an in-person interview. Read it and reason it out.",
  cut: "Cutting is disabled — this is a closed-book exercise.",
  contextmenu: "Right-click is disabled here — closed-book by design.",
  drag: "Dragging text is disabled — closed-book by design.",
  paste: "Pasting is disabled by design — type out your own response.",
  pasteCode:
    "Pasting is disabled — you can copy your draft OUT to test, but retype any fixes here so you understand every line.",
  devtools: "Developer tools are discouraged — this is a closed-book exercise.",
};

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

export default function StudentApp() {
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState<"entry" | "quiz">("entry");
  const [state, setState] = useState<AttemptState | null>(null);
  const [entryCode, setEntryCode] = useState("");
  const [entryError, setEntryError] = useState<string | null>(null);
  const [toast, setToastState] = useState<Notice | null>(null);
  // Track the quiz number we loaded so a mid-session section flip is detectable.
  const loadedQuiz = useRef<number | null>(null);
  const [movedTo, setMovedTo] = useState<number | null>(null);

  const setToast = useCallback((msg: string) => setToastState({ msg, kind: "error" }), []);
  const notify = useCallback((msg: string) => setToastState({ msg, kind: "notice" }), []);
  const clearToast = useCallback(() => setToastState(null), []);

  // Anti-cheat keyboard deterrents (kept from v1).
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
      if (e.key === "F12" || (mod && e.shiftKey && ["i", "j", "c"].includes(k))) {
        e.preventDefault();
        notify(BLOCK_MESSAGES.devtools);
        return;
      }
      if (phase === "entry") return;
      if (mod && !e.shiftKey && !e.altKey) {
        if (k === "c" || k === "x") {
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

  const loadAttempt = useCallback(async (): Promise<LoadResult> => {
    const res = await fetchRetry("/api/attempt", { cache: "no-store" });
    if (res.status === 401) {
      setPhase("entry");
      setLoading(false);
      return "unauth";
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      // 409 no_active_quiz: signed in (authed) but section has no quiz yet.
      if (res.status === 409) {
        setState(null);
        setPhase("quiz");
        setLoading(false);
        setToast(ERROR_MESSAGES[body.error ?? ""] ?? ERROR_MESSAGES.server_error);
        return "noquiz";
      }
      setToast(ERROR_MESSAGES.server_error);
      setLoading(false);
      return "error";
    }
    const data = (await res.json()) as AttemptState;
    if (loadedQuiz.current !== null && loadedQuiz.current !== data.module.quiz_number) {
      setMovedTo(data.module.quiz_number);
    }
    loadedQuiz.current = data.module.quiz_number;
    setState(data);
    setPhase("quiz");
    setLoading(false);
    return "authed";
  }, [setToast]);

  // On mount: try the existing session, then a cached code, then a ONE-TIME silent
  // cross-app SSO bounce (§A) before finally showing the code-entry screen.
  useEffect(() => {
    stripSsoNoneParam(); // clean a `?sso=none` marker left by a no-session bounce
    (async () => {
      const first = await loadAttempt();
      // Only an actual 401 means "unauthenticated". "noquiz" (409) is authed but
      // has no open quiz, and "error"/"authed" must NOT trigger an SSO redirect.
      if (first !== "unauth") return;

      const cached = typeof window !== "undefined" ? localStorage.getItem(CODE_KEY) : null;
      if (cached) {
        const res = await fetchRetry("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: cached }),
        });
        if (res.ok) {
          setLoading(true);
          await loadAttempt();
          return;
        }
        localStorage.removeItem(CODE_KEY); // stale code: avoid a 401 loop
      }

      // Still unauthenticated → attempt a single silent cross-app SSO round-trip.
      // trySilentSSO sets the `dso_sso_tried` guard BEFORE navigating, so a return
      // with ?sso=none can never re-trigger it. Keep showing "Loading…" during the
      // redirect instead of flashing the code-entry screen.
      if (trySilentSSO("practice")) setLoading(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = async () => {
    setEntryError(null);
    const code = entryCode.trim();
    const res = await fetchRetry("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (res.ok) {
      localStorage.setItem(CODE_KEY, code);
      clearSsoTried(); // manual login: let a later logout+reopen re-check the other app
      setLoading(true);
      await loadAttempt();
    } else {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setEntryError(ERROR_MESSAGES[body.error ?? ""] ?? ERROR_MESSAGES.server_error);
    }
  };

  const signOut = async () => {
    await fetchRetry("/api/session", { method: "DELETE" }).catch(() => {});
    localStorage.removeItem(CODE_KEY);
    loadedQuiz.current = null;
    setState(null);
    setEntryCode("");
    setPhase("entry");
  };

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
        code={entryCode}
        setCode={setEntryCode}
        error={entryError}
        onSubmit={signIn}
      />
    );
  }

  return (
    <>
      {toast && <Toast notice={toast} onClose={clearToast} />}
      <IdentityChip code={localStorageCode()} onSignOut={signOut} />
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
            You&apos;re signed in, but your section doesn&apos;t have a quiz open right now.
            It opens at class time.
          </p>
        </div>
      )}
    </>
  );
}

function localStorageCode(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(CODE_KEY) ?? "";
}

// ---------------------------------------------------------------------------
function EntryScreen({
  code,
  setCode,
  error,
  onSubmit,
}: {
  code: string;
  setCode: (s: string) => void;
  error: string | null;
  onSubmit: () => void;
}) {
  return (
    <div className="card">
      <h1>USC DSO 576 — Practice Quiz</h1>
      <p className="muted">
        Closed-book practice with instant feedback. Enter your personal access code to begin —
        it&apos;s on your roster welcome email (and in the course setup site).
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

function IdentityChip({ code, onSignOut }: { code: string; onSignOut: () => void }) {
  // Show the student their access code partly visible (first char + last two, via
  // maskCode — identical treatment + label across all three apps) so they can
  // recognise their own credential and confirm they're signed in correctly, with an
  // inline reveal for the rest. A neighbour still can't shoulder-surf the full code.
  // It's their own credential, already held client-side (localStorage); reveal is
  // local UI only — never logged/sent.
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="identity-chip">
      <span className="muted small">
        {code ? (
          <>
            Code: <code>{revealed ? code : maskCode(code)}</code>
            <button
              type="button"
              onClick={() => setRevealed((r) => !r)}
              aria-pressed={revealed}
              aria-label={revealed ? "Hide access code" : "Show access code"}
              style={revealToggleStyle}
            >
              {revealed ? "hide" : "show"}
            </button>
          </>
        ) : (
          "signed in"
        )}
      </span>
      <button className="secondary" onClick={onSignOut}>
        Sign out
      </button>
    </div>
  );
}

// Inline link-styled toggle for the masked access-code reveal (shared look with
// the in-class app; self-contained so it needs no extra CSS).
const revealToggleStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  padding: 0,
  marginLeft: 6,
  color: "inherit",
  font: "inherit",
  textDecoration: "underline",
  cursor: "pointer",
};

// ---------------------------------------------------------------------------
function QuizRunner({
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
    return (
      <GenerateMore state={state} setToast={setToast} />
    );
  }

  const item = items[idx];

  const titleCard = (
    <div className="card">
      <div className="spread">
        <h1 style={{ fontSize: "1.3rem" }}>
          {quizHeading(state.module.quiz_number, state.module.label)}
        </h1>
        <span className="muted small">
          {state.section_id ? `${SECTION_LABEL[state.section_id] ?? state.section_id} section` : ""}
        </span>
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

  return (
    <>
      {titleCard}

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
          aria-label="Homework progress"
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={required}
        >
          <span style={{ width: `${(done / Math.max(1, required)) * 100}%` }} />
        </div>
        <span className="small muted">
          {hwDone ? "Homework complete ✓" : `Homework: ${done}/${required}`}
        </span>
      </div>
      {hwDone && (
        <p className="small muted" style={{ margin: "6px 0 0" }}>
          Nice work — keep practicing as long as you like.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function QuestionCard({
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const answered =
    q.type === "mcq"
      ? selectedChoice.length > 0
      : answerText.trim().length >= q.min_answer_chars;
  const tooShort =
    q.type === "short_answer" && answerText.trim().length < q.min_answer_chars;

  // Draft autosave (only while uncommitted).
  const save = useCallback(
    (value: { answer_text: string; selected_choice: string }) => {
      void fetchRetry("/api/response", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question_id: q.id,
          answer_text: q.type === "short_answer" ? value.answer_text : null,
          selected_choice: q.type === "mcq" ? value.selected_choice : null,
        }),
        keepalive: true,
      });
    },
    [q.id, q.type]
  );

  const onAnswerChange = (text: string, choice: string) => {
    setAnswerText(text);
    setSelectedChoice(choice);
    if (timer.current) clearTimeout(timer.current);
    if (q.type === "mcq") {
      save({ answer_text: text, selected_choice: choice });
    } else {
      timer.current = setTimeout(() => save({ answer_text: text, selected_choice: choice }), 700);
    }
  };

  const pollEvaluation = useCallback(
    async (attemptsLeft = 12) => {
      if (attemptsLeft <= 0) return;
      await new Promise((r) => setTimeout(r, 2000));
      const res = await fetchRetry(`/api/evaluation?question_id=${encodeURIComponent(q.id)}`, {
        cache: "no-store",
      });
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
    if (timer.current) {
      clearTimeout(timer.current);
      save({ answer_text: answerText, selected_choice: selectedChoice });
    }
    try {
      const res = await fetchRetry("/api/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question_id: q.id }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setToast(ERROR_MESSAGES[b.error ?? ""] ?? ERROR_MESSAGES.server_error);
        setCommitting(false);
        return;
      }
      const body = (await res.json()) as { reveal: ItemReveal };
      onPatch({
        is_committed: true,
        reveal: body.reveal,
        answer_text: answerText,
        selected_choice: selectedChoice,
      });
      if (body.reveal.eval_status === "pending") void pollEvaluation();
    } catch {
      setToast(ERROR_MESSAGES.server_error);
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

      <div className="qcontent" {...blockHandlers(notify)}>
        <PromptView text={q.prompt} />
      </div>

      {item.is_committed && item.reveal ? (
        <Reveal item={item} answerText={answerText} selectedChoice={selectedChoice} setToast={setToast} />
      ) : (
        <>
          <AnswerInput
            q={q}
            answerText={answerText}
            selectedChoice={selectedChoice}
            onChange={onAnswerChange}
            notify={notify}
          />
          {!confirming ? (
            <div style={{ marginTop: 16 }}>
              <button disabled={!answered || committing} onClick={onCommitClick}>
                {committing ? "Committing…" : "Commit answer"}
              </button>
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

function AnswerInput({
  q,
  answerText,
  selectedChoice,
  onChange,
  notify,
}: {
  q: ClientQuestion;
  answerText: string;
  selectedChoice: string;
  onChange: (text: string, choice: string) => void;
  notify: (m: string) => void;
}) {
  if (q.type === "mcq") {
    return (
      <div role="radiogroup" aria-label="Answer options">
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

function Reveal({
  item,
  answerText,
  selectedChoice,
  setToast,
}: {
  item: ClientItem;
  answerText: string;
  selectedChoice: string;
  setToast: (s: string) => void;
}) {
  const q = item.question;
  const r = item.reveal!;
  const [reEvaluating, setReEvaluating] = useState(false);

  if (q.type === "mcq") {
    return (
      <div className="reveal">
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
    <div className="reveal">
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
                await fetchRetry("/api/evaluation", {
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

// ---------------------------------------------------------------------------
// Review: every committed item (prompt + answer + reveal), served from in-memory
// state. "Save to Markdown" builds the doc client-side, reusing mdCache so only
// changed items are re-rendered (no DB round-trip).
function ReviewSummary({
  state,
  mdCache,
  onBack,
  setToast,
  notify,
}: {
  state: AttemptState;
  mdCache: React.MutableRefObject<Map<string, string>>;
  onBack: () => void;
  setToast: (s: string) => void;
  notify: (s: string) => void;
}) {
  const committed = [...state.items]
    .filter((it) => it.is_committed)
    .sort((a, b) => a.question.order_index - b.question.order_index);

  const onSave = () => {
    try {
      const md = buildDownloadMarkdown(
        {
          studentName: state.student_name,
          moduleSlug: state.module.slug,
          moduleLabel: state.module.label,
          quizNumber: state.module.quiz_number,
          dateISO: new Date().toISOString().slice(0, 10),
          items: state.items,
        },
        mdCache.current
      );
      const filename = `quiz-${String(state.module.quiz_number).padStart(2, "0")}-${slugifyName(
        state.student_name
      )}.md`;
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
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
  };

  return (
    <div className="card">
      <div
        className="row"
        style={{
          position: "sticky",
          top: 0,
          background: "var(--panel)",
          padding: "8px 0",
          marginBottom: 4,
          borderBottom: "1px solid var(--border)",
          zIndex: 1,
        }}
      >
        <button onClick={onSave}>Save to Markdown</button>
        <button className="secondary" onClick={onBack}>
          ← Back to questions
        </button>
      </div>

      {committed.length === 0 ? (
        <p className="muted" style={{ marginTop: 12 }}>
          You haven&apos;t committed any questions yet.
        </p>
      ) : (
        committed.map((it, i) => (
          <div key={it.question.id} style={{ marginTop: 20 }}>
            <div className="spread" style={{ marginBottom: 8 }}>
              <span className="pill">
                {i + 1}. {it.question.type === "mcq" ? "Multiple choice" : "Short answer"}
                {it.question.is_homework ? "" : " · extra practice"}
              </span>
            </div>
            <div className="qcontent" {...blockHandlers(notify)}>
              <PromptView text={it.question.prompt} />
            </div>
            <Reveal
              item={it}
              answerText={it.answer_text ?? ""}
              selectedChoice={it.selected_choice ?? ""}
              setToast={setToast}
            />
          </div>
        ))
      )}
    </div>
  );
}

function DownloadButton({ setToast }: { setToast: (s: string) => void }) {
  return (
    <button
      className="secondary"
      onClick={async () => {
        try {
          const res = await fetchRetry("/api/download");
          if (!res.ok) {
            setToast(ERROR_MESSAGES.server_error);
            return;
          }
          const blob = await res.blob();
          const cd = res.headers.get("Content-Disposition") ?? "";
          const match = /filename="?([^"]+)"?/i.exec(cd);
          const filename = match ? match[1] : "practice-quiz.md";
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
      }}
    >
      Download everything so far (Markdown)
    </button>
  );
}

function GenerateMore({
  state,
  setToast,
}: {
  state: AttemptState;
  setToast: (s: string) => void;
}) {
  const prompt = generateMorePrompt({
    quizNumber: state.module.quiz_number,
    label: state.module.label,
    description: state.module.description,
  });
  const [copied, setCopied] = useState(false);
  return (
    <div className="card generate-more">
      <h1>Practice complete — copying allowed here ✅</h1>
      <p className="muted">
        You&apos;ve committed every question in Quiz {state.module.quiz_number}. Nice work. To keep
        going, generate more with your school AI:
      </p>
      <ol>
        {GENERATE_MORE_STEPS.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <div className="row">
        <DownloadButton setToast={setToast} />
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(prompt);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              setToast("Couldn't copy — select the text below and copy manually.");
            }
          }}
        >
          {copied ? "Copied ✓" : "Copy the prompt"}
        </button>
      </div>
      <pre className="generate-more-prompt" style={{ userSelect: "text", whiteSpace: "pre-wrap" }}>
        {prompt}
      </pre>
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
