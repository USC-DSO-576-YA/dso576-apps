"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PromptView from "@/components/shared/PromptView";
import FreeTextNotice from "@/components/shared/FreeTextNotice";
import SaveIndicator, { type SaveStatus, type SaveErrorKind } from "@/components/shared/SaveIndicator";
import PartList from "@/components/shared/quiz-parts/PartView";
import { emptyCellCount } from "@/components/shared/quiz-parts/util";
import Reveal from "./Reveal";
import { fetchRetry } from "@/lib/clientFetch";
import { DEFAULT_MIN_CHARS, partKindSpec, type PartAnswer } from "@/lib/quiz/parts";
import type { ClientItem, ClientQuestion, ItemReveal } from "@/lib/quiz/types";
import { ERROR_MESSAGES, blockHandlers } from "./messages";

// One question: title + prompt + its ordered parts (inputs dispatch on kind
// via the shared quiz-parts components) + autosave indicator + commit-to-
// reveal. Drafts save as PARTIAL maps ({answers: {partId: value}}) — only the
// changed part goes over the wire, merged per-part server-side. On commit,
// focus moves to the reveal container (a polite live region — see Reveal.tsx)
// so screen readers land on the verdict and hear the async AI feedback arrive.

/** Kinds whose input is typed (debounced autosave); picks save immediately. */
const TYPED_KINDS = new Set(["text", "code", "table", "blanks"]);

/** Pill label: single-part questions wear their kind's label. */
function pillLabel(q: ClientQuestion): string {
  if (q.parts.length === 1) return partKindSpec(q.parts[0].kind).label;
  return q.is_coding ? "Multi-part · coding" : "Multi-part";
}

export default function QuestionCard({
  item,
  routeLabel = null,
  skipConfirm,
  setSkipConfirm,
  onPatch,
  setToast,
  notify,
}: {
  item: ClientItem;
  /** Route label for the pill row ("A · Expression reduction…") — the old
   *  standalone route header, demoted here (SAMPLE_QUIZZES_PLAN.md). */
  routeLabel?: string | null;
  skipConfirm: boolean;
  setSkipConfirm: (b: boolean) => void;
  onPatch: (patch: Partial<ClientItem>) => void;
  setToast: (s: string) => void;
  notify: (s: string) => void;
}) {
  const q = item.question;
  const [answers, setAnswers] = useState<Record<string, PartAnswer>>(item.answers);
  const [confirming, setConfirming] = useState(false);
  const [committing, setCommitting] = useState(false);
  // A failed commit stays visible (inline, next to the button) until a retry
  // succeeds — a 5s toast alone left the question looking committable with no
  // trace of the failure.
  const [commitFailed, setCommitFailed] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<SaveErrorKind>("network");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The parts whose latest values still need saving (flushed on debounce/commit).
  const pending = useRef<Map<string, PartAnswer | null>>(new Map());
  // ALL draft saves ride this one promise chain, each awaiting the previous.
  // Unserialized saves race: two rapid pick clicks fire two concurrent POSTs,
  // and if they land out of order the server keeps the STALE earlier value —
  // which commit then grades (observed in prod: a two-pick multi_select stored
  // as one pick). doCommit awaits the whole chain before POSTing commit.
  const saveChain = useRef<Promise<void>>(Promise.resolve());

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

  // Commit gate — soft-complete: every part attempted per its kind's
  // isAnswered (the same registry function the server enforces).
  const answered = q.parts.every((p) =>
    partKindSpec(p.kind).isAnswered(answers[p.id] ?? null, p)
  );
  const emptyCells = emptyCellCount(q.parts, answers);

  /** The gate hint for the first unanswered part (min_chars gets a count). */
  const gateHint = (): string => {
    for (const p of q.parts) {
      if (partKindSpec(p.kind).isAnswered(answers[p.id] ?? null, p)) continue;
      if (p.kind === "text" || p.kind === "code") {
        const min = p.min_chars ?? DEFAULT_MIN_CHARS;
        const len = typeof answers[p.id] === "string" ? (answers[p.id] as string).trim().length : 0;
        const where = q.parts.length > 1 ? `Part ${p.id}: write` : "Write";
        return `${where} at least ${min} characters (you have ${len}).`;
      }
    }
    return "Answer every part to commit. Committing is final and reveals the answer.";
  };

  // Draft autosave — PARTIAL map: only the changed part(s) go over the wire.
  const save = useCallback(
    async (partial: Record<string, PartAnswer | null>) => {
      if (Object.keys(partial).length === 0) return;
      setSaveStatus("saving");
      try {
        const res = await fetchRetry("/api/quiz/response", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question_id: q.id, answers: partial }),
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
    [q.id]
  );

  const flushPending = useCallback(() => {
    const partial = Object.fromEntries(pending.current);
    pending.current = new Map();
    // Queue behind every earlier save so drafts reach the server in click
    // order. save() resolves on failure (it reports via saveStatus), but keep
    // a catch anyway — one surprise rejection must not wedge the chain.
    const queued = saveChain.current.then(() => save(partial));
    saveChain.current = queued.catch(() => {});
    return queued;
  }, [save]);

  const onChangePart = (partId: string, value: PartAnswer | null) => {
    setAnswers((prev) => {
      const next = { ...prev };
      if (value === null) delete next[partId];
      else next[partId] = value;
      return next;
    });
    pending.current.set(partId, value);
    if (timer.current) clearTimeout(timer.current);
    const cfg = q.parts.find((p) => p.id === partId);
    if (cfg && TYPED_KINDS.has(cfg.kind)) {
      setSaveStatus("saving");
      timer.current = setTimeout(() => void flushPending(), 700);
    } else {
      void flushPending();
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
    if (timer.current) clearTimeout(timer.current);
    if (pending.current.size > 0) flushPending();
    // Await the FULL chain — queued and in-flight saves alike — before
    // committing: /api/quiz/commit grades the server's stored draft, so an
    // unfinished save means grading a stale answer.
    await saveChain.current;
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
        answers,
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
          {pillLabel(q)}
          {q.is_homework ? "" : " · extra practice"}
        </span>
        {routeLabel && (
          <span className="pill">
            {q.route} · {routeLabel}
          </span>
        )}
      </div>

      <h2 className="qtitle">{q.title}</h2>

      <div className="qcontent" id={promptId} {...blockHandlers(notify)}>
        <PromptView text={q.prompt} />
      </div>

      {item.is_committed && item.reveal ? (
        <Reveal item={item} answers={answers} setToast={setToast} revealRef={revealRef} />
      ) : (
        <>
          {/* Shared free-text privacy notice (plan §4.7) — once per question,
              only when it has an open text/code part to type into. */}
          {q.has_open_parts && <FreeTextNotice />}
          <PartList
            qid={q.id}
            promptId={promptId}
            parts={q.parts}
            answers={answers}
            reveal={null}
            onChangePart={onChangePart}
            notify={notify}
          />
          <SaveIndicator
            status={saveStatus}
            errorKind={saveError}
            onRetry={() => void flushPending()}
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
                  {gateHint()}
                </p>
              )}
              {answered && emptyCells > 0 && (
                <p className="small muted part-empty-warning" style={{ marginTop: 6 }}>
                  {emptyCells} cell{emptyCells === 1 ? "" : "s"} still empty — empty cells
                  are graded incorrect.
                </p>
              )}
            </div>
          ) : (
            <div className="confirm-inline" style={{ marginTop: 16 }}>
              <span className="small">
                Commit is final — reveal the answer?
                {emptyCells > 0 && (
                  <>
                    {" "}
                    ({emptyCells} cell{emptyCells === 1 ? "" : "s"} still empty — they
                    grade incorrect.)
                  </>
                )}
              </span>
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
