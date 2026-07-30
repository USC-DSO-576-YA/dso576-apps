"use client";

import { useState } from "react";
import PromptView from "@/components/shared/PromptView";
import PartList from "@/components/shared/quiz-parts/PartView";
import CopyHandle from "./CopyHandle";
import { useApiGet } from "@/components/shared/useApiGet";
import { CHECKIN_LABELS, type CheckinStatus } from "@/lib/me/limits";
import { formatWhen } from "@/components/shared/format";
import { quizHeading } from "@/lib/quiz/quizzes";
import type { ClientItem } from "@/lib/quiz/types";

// The office-hours dossier (plan §4.5): one account's check-in history
// (struggling highlighted), latest quiz answers + AI feedback, in-class
// responses (incl. end-of-session reflections), and the whole-term
// participation numbers. Pseudonymous — titled by the account's public HANDLE.
// PII-scrub affordances (plan §2.4): per-row Redact (content-clear, keeps the
// row + participation credit) on check-ins + in-class responses, Clear-answer
// on open quiz parts, and the instructor-note editor.

interface Dossier {
  ok?: boolean;
  account: {
    id: string;
    handle: string;
    section_id: string | null;
    created_on: string | null;
    first_login_on: string | null;
    instructor_note: string | null;
  };
  checkins: { id: number; status: CheckinStatus; message?: string; created_on: string }[];
  quiz: {
    attempts: {
      quiz_number: number;
      label: string;
      /** R = min(S × E, pool) — the sample-quizzes participation target. */
      required_total: number;
      homework_committed: number;
      pool_committed: number;
      pool_size: number;
      last_committed_on: string | null;
    }[];
    latest: {
      module: { quiz_number: number; label: string };
      items: ClientItem[];
    } | null;
  };
  class_history: {
    submission_id: string;
    session_id: string;
    title: string;
    label: string | null;
    is_warmup: boolean;
    opened_at: string;
    submitted: boolean;
    fields: {
      id: string;
      type: "text" | "mcq" | "code";
      label: string;
      choices: { id: string; text: string }[] | null;
    }[];
    responses: Record<string, string>;
  }[];
  participation: {
    quiz_attempts: number;
    quiz_items_committed: number;
    class_submissions: number;
    in_class: { submitted: number; held: number; rate: number | null };
    current_quiz: { quiz_number: number; committed: number; required: number } | null;
    note: string;
  };
}

type State =
  | { s: "loading" }
  | { s: "unauthorized" }
  | { s: "forbidden" }
  | { s: "not_found" }
  | { s: "error" }
  | { s: "ok"; d: Dossier };

/** POST one dossier mutation (note / redactions / clear-answer). */
async function postAction(accountId: string, body: Record<string, unknown>): Promise<boolean> {
  const res = await fetch(`/api/admin/account/${encodeURIComponent(accountId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const b = (await res.json().catch(() => null)) as { ok?: boolean } | null;
  return Boolean(res.ok && b?.ok);
}

export default function AccountDossier({ accountId }: { accountId: string }) {
  const dossierQ = useApiGet<Dossier>(`/api/admin/account/${encodeURIComponent(accountId)}`);
  const state: State = dossierQ.data
    ? { s: "ok", d: dossierQ.data }
    : dossierQ.error === null
      ? { s: "loading" }
      : dossierQ.error.status === 401
        ? { s: "unauthorized" }
        : dossierQ.error.status === 403
          ? { s: "forbidden" }
          : dossierQ.error.status === 404
            ? { s: "not_found" }
            : { s: "error" };

  if (state.s === "loading") {
    return (
      <p className="sr-only" role="status">
        Loading…
      </p>
    );
  }
  if (state.s === "unauthorized") {
    return (
      <div className="card">
        <h1>Instructor sign-in required</h1>
        <p>
          Sign in on the <a href="/admin">admin console</a>, then come back to this page.
        </p>
      </div>
    );
  }
  if (state.s === "forbidden") {
    return (
      <div className="card">
        <h1>Not your section</h1>
        <p>This account is in another instructor&rsquo;s section.</p>
      </div>
    );
  }
  if (state.s === "not_found") {
    return (
      <div className="card">
        <h1>Account not found</h1>
        <p>
          No account with this id. Back to the <a href="/admin">admin console</a>.
        </p>
      </div>
    );
  }
  if (state.s === "error") {
    return (
      <div className="card">
        <h1>Couldn&rsquo;t load the dossier</h1>
        <p>Check your connection and reload.</p>
      </div>
    );
  }

  const d = state.d;

  const patchEval = (
    questionId: string,
    evalStatus: "done" | "failed",
    feedback: string | null
  ) => {
    dossierQ.setData((prev) => {
      if (!prev || !prev.quiz.latest) return prev;
      return {
        ...prev,
        quiz: {
          ...prev.quiz,
          latest: {
            ...prev.quiz.latest,
            items: prev.quiz.latest.items.map((it) =>
              it.question.id === questionId && it.reveal
                ? {
                    ...it,
                    reveal: {
                      ...it.reveal,
                      eval_status: evalStatus,
                      ai_evaluation: feedback ? { feedback_markdown: feedback } : null,
                    },
                  }
                : it
            ),
          },
        },
      };
    });
  };

  const redactCheckin = async (checkinId: number) => {
    if (!window.confirm("Clear this check-in's message? The row and status stay (participation is unaffected).")) return;
    if (await postAction(accountId, { action: "redact_checkin", checkin_id: checkinId })) {
      dossierQ.setData((prev) =>
        prev
          ? {
              ...prev,
              checkins: prev.checkins.map((c) =>
                c.id === checkinId ? { ...c, message: undefined } : c
              ),
            }
          : prev
      );
    }
  };

  const redactSubmission = async (submissionId: string) => {
    if (!window.confirm("Clear this in-class response? The row and its submitted credit stay.")) return;
    if (await postAction(accountId, { action: "redact_submission", submission_id: submissionId })) {
      dossierQ.setData((prev) =>
        prev
          ? {
              ...prev,
              class_history: prev.class_history.map((s) =>
                s.submission_id === submissionId ? { ...s, responses: {} } : s
              ),
            }
          : prev
      );
    }
  };

  return (
    <>
      <div className="admin-head">
        <h1>
          <CopyHandle handle={d.account.handle} />
        </h1>
        <a className="btn-link" href="/admin">
          ← Admin console
        </a>
      </div>
      <p className="dossier-who">
        {d.account.section_id ? <>section {d.account.section_id}</> : <>no section</>}
        {" · "}
        {d.account.first_login_on ? `first login ${d.account.first_login_on}` : "never signed in"}
        {d.account.created_on ? <> · enrolled {d.account.created_on}</> : null}
      </p>

      <NoteEditor
        accountId={accountId}
        initial={d.account.instructor_note ?? ""}
        onSaved={(note) =>
          dossierQ.setData((prev) =>
            prev ? { ...prev, account: { ...prev.account, instructor_note: note } } : prev
          )
        }
      />

      <section className="card dossier-card" aria-label="Check-ins">
        <h2>Check-ins</h2>
        {d.checkins.length === 0 ? (
          <p className="muted">No check-ins yet.</p>
        ) : (
          <ul className="dossier-checkins">
            {d.checkins.map((c) => (
              <li
                key={c.id}
                className={c.status === "struggling" ? "checkin struggling" : "checkin"}
              >
                <span className={`me-status-dot ${c.status}`} aria-hidden="true" />
                <span>
                  <strong>{CHECKIN_LABELS[c.status]}</strong>
                  {c.message ? <> — {c.message}</> : null}
                </span>
                <span className="dossier-when">{formatWhen(c.created_on)}</span>
                {c.message ? (
                  <button
                    type="button"
                    className="btn btn-small admin-redact"
                    onClick={() => void redactCheckin(c.id)}
                  >
                    Redact
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card dossier-card" aria-label="Latest quiz">
        <h2>
          Latest quiz
          {d.quiz.latest ? (
            <>
              {" "}
              — {quizHeading(d.quiz.latest.module.quiz_number, d.quiz.latest.module.label)}
            </>
          ) : null}
        </h2>
        {d.quiz.attempts.length > 0 && (
          <p className="muted dossier-attempts">
            {d.quiz.attempts
              .map(
                (a) =>
                  `Q${a.quiz_number}: ${a.homework_committed}/${a.required_total} hw` +
                  (a.pool_committed > a.homework_committed
                    ? ` (+${a.pool_committed - a.homework_committed} extra)`
                    : "")
              )
              .join(" · ")}
          </p>
        )}
        {!d.quiz.latest || d.quiz.latest.items.length === 0 ? (
          <p className="muted">No committed quiz answers yet.</p>
        ) : (
          d.quiz.latest.items.map((it, i) => (
            <DossierQuizItem
              key={it.question.id}
              item={it}
              n={i + 1}
              accountId={d.account.id}
              onEvalDone={patchEval}
            />
          ))
        )}
      </section>

      <section className="card dossier-card" aria-label="In-class responses">
        <h2>In-class responses</h2>
        {d.class_history.length === 0 ? (
          <p className="muted">No in-class submissions yet.</p>
        ) : (
          d.class_history.map((s) => (
            <details key={s.submission_id} className="me-history-item">
              <summary>
                <strong>{s.title}</strong>
                <span className="me-history-meta">
                  {s.label ? <>{s.label} · </> : null}
                  {formatWhen(s.opened_at)}
                  {s.is_warmup ? " · warm-up" : ""}
                  {s.submitted ? " · submitted" : " · draft"}
                </span>
              </summary>
              {s.fields.map((f) => {
                const raw = s.responses[f.id] ?? "";
                const choice = f.type === "mcq" ? (f.choices ?? []).find((c) => c.id === raw) : null;
                return (
                  <div key={f.id} className="me-class-field">
                    <p className="dossier-kicker">{f.label}</p>
                    {f.type === "code" && raw ? (
                      <pre className="class-code-resp">{raw}</pre>
                    ) : (
                      <p className="dossier-answer">
                        {choice ? `(${choice.id}) ${choice.text}` : raw || "(no answer)"}
                      </p>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                className="btn btn-small admin-redact"
                onClick={() => void redactSubmission(s.submission_id)}
              >
                Redact response
              </button>
            </details>
          ))
        )}
      </section>

      <section className="card dossier-card" aria-label="Participation">
        <h2>Participation</h2>
        <p>
          In-class: {d.participation.in_class.submitted}/{d.participation.in_class.held}{" "}
          sessions
          {d.participation.in_class.rate !== null
            ? ` (${Math.round(d.participation.in_class.rate * 100)}%)`
            : " (—)"}{" "}
          ·{" "}
          {d.participation.current_quiz
            ? `Quiz ${d.participation.current_quiz.quiz_number}: ${d.participation.current_quiz.committed}/${d.participation.current_quiz.required} committed`
            : "no current quiz"}
        </p>
        <p>
          Whole term: {d.participation.class_submissions} in-class submission
          {d.participation.class_submissions === 1 ? "" : "s"} ·{" "}
          {d.participation.quiz_items_committed} quiz answers committed across{" "}
          {d.participation.quiz_attempts} quiz
          {d.participation.quiz_attempts === 1 ? "" : "zes"}
        </p>
        <p className="muted">{d.participation.note}</p>
      </section>
    </>
  );
}

/** Instructor note editor (plan §2.4): textarea + save; the hint is verbatim. */
function NoteEditor({
  accountId,
  initial,
  onSaved,
}: {
  accountId: string;
  initial: string;
  onSaved: (note: string | null) => void;
}) {
  const [note, setNote] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setBusy(true);
    setSaved(false);
    const ok = await postAction(accountId, { action: "note", note });
    setBusy(false);
    if (ok) {
      setSaved(true);
      onSaved(note.trim() ? note.trim() : null);
      setTimeout(() => setSaved(false), 1500);
    }
  };

  return (
    <section className="card dossier-card" aria-label="Instructor note">
      <h2>Instructor note</h2>
      <p className="small muted">
        Handles only — no names; this text is stored outside USC systems.
      </p>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        aria-label="instructor note"
        placeholder="A note shown to this student on /me…"
      />
      <div className="admin-row">
        <button type="button" className="btn btn-small btn-primary" onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save note"}
        </button>
        {saved && <span className="me-verdict good">Saved</span>}
      </div>
    </section>
  );
}

/** One latest-quiz item: parts-era badges + the SAME shared per-part reveal
 *  components as /quiz and /me, plus Re-evaluate and Clear-answer (redaction)
 *  for open-part questions. Exported for the parts-era history render test. */
export function DossierQuizItem({
  item,
  n,
  accountId,
  onEvalDone,
}: {
  item: ClientItem;
  n: number;
  accountId: string;
  onEvalDone: (questionId: string, evalStatus: "done" | "failed", feedback: string | null) => void;
}) {
  const q = item.question;
  const r = item.reveal;
  const autoOnly = r !== null && r.auto_parts_total > 0 && !r.has_open_parts;
  return (
    <div className="dossier-quiz-item">
      <p className="dossier-kicker">
        {n}. {q.title}
        {r && autoOnly && (
          <span className={`me-verdict ${r.is_correct ? "good" : "bad"}`}>
            {r.is_correct ? "Correct" : "Incorrect"}
          </span>
        )}
        {r && !autoOnly && r.auto_parts_total > 0 && (
          <span className="me-verdict">
            Auto parts {r.auto_parts_correct}/{r.auto_parts_total}
          </span>
        )}
        {r?.has_open_parts && (
          <>
            {r.eval_status === "failed" && (
              <span className="me-verdict bad">AI feedback failed</span>
            )}
            {r.eval_status === "pending" && (
              <span className="me-verdict">AI feedback pending</span>
            )}
            <ReevaluateButton accountId={accountId} questionId={q.id} onDone={onEvalDone} />
            <ClearAnswerButton accountId={accountId} questionId={q.id} />
          </>
        )}
      </p>
      <details>
        <summary>Prompt</summary>
        <div className="qcontent">
          <PromptView text={q.prompt} />
        </div>
      </details>
      <PartList qid={q.id} parts={q.parts} answers={item.answers} reveal={r} />
      {r?.ai_evaluation?.feedback_markdown && (
        <details>
          <summary>AI feedback</summary>
          <div className="qcontent">
            <PromptView text={r.ai_evaluation.feedback_markdown} />
          </div>
        </details>
      )}
    </div>
  );
}

function ReevaluateButton({
  accountId,
  questionId,
  onDone,
}: {
  accountId: string;
  questionId: string;
  onDone: (questionId: string, evalStatus: "done" | "failed", feedback: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<"done" | "failed" | null>(null);

  const run = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch("/api/admin/quiz/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: accountId, question_id: questionId }),
      });
      const b = (await r.json().catch(() => ({}))) as {
        eval_status?: "done" | "failed";
        feedback_markdown?: string | null;
      };
      if (!r.ok || !b.eval_status) {
        setNote("failed");
      } else {
        setNote(b.eval_status);
        onDone(questionId, b.eval_status, b.feedback_markdown ?? null);
      }
    } catch {
      setNote("failed");
    }
    setBusy(false);
  };

  return (
    <>
      <button type="button" className="btn btn-small" disabled={busy} onClick={run}>
        {busy ? (
          <>
            <span className="spinner" aria-hidden="true" /> Re-evaluating…
          </>
        ) : (
          "Re-evaluate"
        )}
      </button>
      {note === "done" && <span className="me-verdict good">Re-evaluated</span>}
      {note === "failed" && <span className="me-verdict bad">Eval failed</span>}
    </>
  );
}

/** Clear-answer redaction (plan §2.4): deletes the eval_cache row + AI feedback
 *  and blanks the open-part answers while KEEPING participation credit. */
function ClearAnswerButton({ accountId, questionId }: { accountId: string; questionId: string }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const run = async () => {
    if (!window.confirm("Clear this student's open answer + AI feedback? The committed credit stays. This is for scrubbing accidental personal details.")) return;
    setBusy(true);
    const ok = await postAction(accountId, { action: "clear_answer", question_id: questionId });
    setBusy(false);
    if (ok) {
      setDone(true);
      window.location.reload();
    }
  };

  return (
    <button type="button" className="btn btn-small admin-redact" disabled={busy || done} onClick={run}>
      {busy ? "Clearing…" : "Clear answer"}
    </button>
  );
}
