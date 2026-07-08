"use client";

import { useEffect, useState } from "react";
import PromptView from "@/components/shared/PromptView";
import type { CheckinStatus } from "@/lib/me/limits";
import { CHECKIN_LABELS, formatWhen } from "@/components/me/MePage";
import { quizHeading } from "@/lib/quiz/quizzes";

// The office-hours dossier (plan §6): one student's profile, check-in history
// (struggling highlighted), latest quiz answers + AI feedback, in-class
// responses (incl. end-of-session reflections), repos, and the whole-term
// participation numbers (same as the Roster tab columns). Reached from the
// Roster tab click-through or by URL (/admin/student/<id>).

interface Dossier {
  student: {
    id: string;
    name: string;
    email: string | null;
    section_id: string | null;
    github_username: string | null;
  };
  profile: {
    preferred_name: string;
    background: string;
    interests: string;
    goals: string;
    anything_else: string;
    updated_at: string | null;
  };
  checkins: { status: CheckinStatus; message?: string; created_at: string }[];
  quiz: {
    attempts: {
      quiz_number: number;
      label: string;
      required_count: number;
      homework_committed: number;
      pool_committed: number;
      pool_size: number;
      last_committed_at: string | null;
    }[];
    latest: {
      module: { quiz_number: number; label: string };
      items: {
        question: {
          id: string;
          type: "mcq" | "short_answer";
          prompt: string;
          choices: { id: string; text: string }[] | null;
        };
        answer_text: string | null;
        selected_choice: string | null;
        reveal: {
          is_correct: boolean | null;
          correct_choice: string | null;
          ai_evaluation: { feedback_markdown?: string } | null;
          eval_status: "none" | "pending" | "done" | "failed";
        } | null;
      }[];
    } | null;
  };
  class_history: {
    session_id: string;
    title: string;
    label: string | null;
    opened_at: string;
    submitted_at: string | null;
    fields: {
      id: string;
      type: "text" | "mcq";
      label: string;
      choices: { id: string; text: string }[] | null;
    }[];
    responses: Record<string, string>;
  }[];
  repos: {
    kind: string;
    repo_full_name: string;
    repo_url: string;
    status: string;
    error: string | null;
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

const PROFILE_ROWS: { key: keyof Dossier["profile"]; label: string }[] = [
  { key: "preferred_name", label: "Preferred name" },
  { key: "background", label: "Background" },
  { key: "interests", label: "Interests" },
  { key: "goals", label: "Goals" },
  { key: "anything_else", label: "Anything else" },
];

export default function StudentDossier({ studentId }: { studentId: string }) {
  const [state, setState] = useState<State>({ s: "loading" });

  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/student/${encodeURIComponent(studentId)}`, { cache: "no-store" })
      .then(async (r) => {
        if (!alive) return;
        if (r.status === 401) return setState({ s: "unauthorized" });
        if (r.status === 403) return setState({ s: "forbidden" });
        if (r.status === 404) return setState({ s: "not_found" });
        if (!r.ok) return setState({ s: "error" });
        const d = (await r.json()) as Dossier;
        setState({ s: "ok", d });
      })
      .catch(() => {
        if (alive) setState({ s: "error" });
      });
    return () => {
      alive = false;
    };
  }, [studentId]);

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
        <p>This student is in another instructor&rsquo;s section.</p>
      </div>
    );
  }
  if (state.s === "not_found") {
    return (
      <div className="card">
        <h1>Student not found</h1>
        <p>
          No student with this id. Back to the <a href="/admin">admin console</a>.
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
  const filledProfile = PROFILE_ROWS.filter((r) => d.profile[r.key]);

  // Patch one item's eval state after a force re-eval so the card updates
  // without a reload.
  const patchEval = (
    questionId: string,
    evalStatus: "done" | "failed",
    feedback: string | null
  ) => {
    setState((prev) => {
      if (prev.s !== "ok" || !prev.d.quiz.latest) return prev;
      return {
        s: "ok",
        d: {
          ...prev.d,
          quiz: {
            ...prev.d.quiz,
            latest: {
              ...prev.d.quiz.latest,
              items: prev.d.quiz.latest.items.map((it) =>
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
        },
      };
    });
  };

  return (
    <>
      <div className="admin-head">
        <h1>{d.student.name}</h1>
        <a className="btn-link" href="/admin">
          ← Admin console
        </a>
      </div>
      <p className="dossier-who">
        {d.student.email ?? "no email (debug student)"}
        {d.student.section_id ? <> · section {d.student.section_id}</> : <> · no section</>}
        {d.student.github_username ? (
          <>
            {" "}
            · GitHub{" "}
            <a
              href={`https://github.com/${d.student.github_username}`}
              target="_blank"
              rel="noreferrer"
            >
              {d.student.github_username}
            </a>
          </>
        ) : (
          <> · no GitHub username</>
        )}
      </p>

      <section className="card dossier-card" aria-label="Profile">
        <h2>Profile</h2>
        {filledProfile.length === 0 ? (
          <p className="muted">They haven&rsquo;t filled in their profile yet.</p>
        ) : (
          <dl className="dossier-profile">
            {filledProfile.map((r) => (
              <div key={r.key}>
                <dt>{r.label}</dt>
                <dd>{d.profile[r.key]}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="card dossier-card" aria-label="Check-ins">
        <h2>Check-ins</h2>
        {d.checkins.length === 0 ? (
          <p className="muted">No check-ins yet.</p>
        ) : (
          <ul className="dossier-checkins">
            {d.checkins.map((c, i) => (
              <li
                key={`${c.created_at}-${i}`}
                className={c.status === "struggling" ? "checkin struggling" : "checkin"}
              >
                <span className={`me-status-dot ${c.status}`} aria-hidden="true" />
                <span>
                  <strong>{CHECKIN_LABELS[c.status]}</strong>
                  {c.message ? <> — {c.message}</> : null}
                </span>
                <span className="dossier-when">{formatWhen(c.created_at)}</span>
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
              {/* quizHeading de-dupes labels that already start "Quiz N — ". */}
              — {quizHeading(d.quiz.latest.module.quiz_number, d.quiz.latest.module.label)}
            </>
          ) : null}
        </h2>
        {d.quiz.attempts.length > 0 && (
          <p className="muted dossier-attempts">
            {d.quiz.attempts
              .map(
                (a) =>
                  `Q${a.quiz_number}: ${a.homework_committed}/${a.required_count} hw` +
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
            <div key={it.question.id} className="dossier-quiz-item">
              <p className="dossier-kicker">
                {i + 1}. {it.question.type === "mcq" ? "MCQ" : "Short answer"}
                {it.question.type === "mcq" && it.reveal && (
                  <span className={`me-verdict ${it.reveal.is_correct ? "good" : "bad"}`}>
                    {it.reveal.is_correct ? "Correct" : "Incorrect"}
                  </span>
                )}
                {it.question.type === "short_answer" && it.reveal && (
                  <>
                    {it.reveal.eval_status === "failed" && (
                      <span className="me-verdict bad">AI feedback failed</span>
                    )}
                    {it.reveal.eval_status === "pending" && (
                      <span className="me-verdict">AI feedback pending</span>
                    )}
                    <ReevaluateButton
                      studentId={d.student.id}
                      questionId={it.question.id}
                      onDone={patchEval}
                    />
                  </>
                )}
              </p>
              <details>
                <summary>Prompt</summary>
                {/* .qcontent: fenced code blocks scroll in place (quiz.css). */}
                <div className="qcontent">
                  <PromptView text={it.question.prompt} />
                </div>
              </details>
              <p className="dossier-answer">
                {it.question.type === "mcq"
                  ? `Answered (${it.selected_choice ?? "—"})` +
                    (it.reveal && it.reveal.is_correct === false
                      ? ` — correct was (${it.reveal.correct_choice ?? "?"})`
                      : "")
                  : it.answer_text || "(empty)"}
              </p>
              {it.reveal?.ai_evaluation?.feedback_markdown && (
                <details>
                  <summary>AI feedback</summary>
                  <div className="qcontent">
                    <PromptView text={it.reveal.ai_evaluation.feedback_markdown} />
                  </div>
                </details>
              )}
            </div>
          ))
        )}
      </section>

      <section className="card dossier-card" aria-label="In-class responses">
        <h2>In-class responses</h2>
        {d.class_history.length === 0 ? (
          <p className="muted">No in-class submissions yet.</p>
        ) : (
          d.class_history.map((s) => (
            <details key={s.session_id} className="me-history-item">
              <summary>
                <strong>{s.title}</strong>
                <span className="me-history-meta">
                  {s.label ? <>{s.label} · </> : null}
                  {formatWhen(s.opened_at)}
                  {s.submitted_at ? " · submitted" : " · draft"}
                </span>
              </summary>
              {s.fields.map((f) => {
                const raw = s.responses[f.id] ?? "";
                const choice = f.type === "mcq" ? (f.choices ?? []).find((c) => c.id === raw) : null;
                return (
                  <div key={f.id} className="me-class-field">
                    <p className="dossier-kicker">{f.label}</p>
                    <p className="dossier-answer">
                      {choice ? `(${choice.id}) ${choice.text}` : raw || "(no answer)"}
                    </p>
                  </div>
                );
              })}
            </details>
          ))
        )}
      </section>

      <section className="card dossier-card" aria-label="Repos">
        <h2>Repos</h2>
        {d.repos.length === 0 ? (
          <p className="muted">
            {d.student.email
              ? "No repos provisioned yet."
              : "Debug student (no USC email) — non-provisionable."}
          </p>
        ) : (
          <ul className="me-repos">
            {d.repos.map((r) => (
              <li key={r.kind}>
                <a href={r.repo_url} target="_blank" rel="noreferrer">
                  <code>{r.repo_full_name}</code>
                </a>{" "}
                · {r.status}
                {r.error ? <span className="dossier-repo-error"> — {r.error}</span> : null}
              </li>
            ))}
          </ul>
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

/**
 * Force re-run of one short answer's AI feedback (POST /api/admin/quiz/evaluate
 * — deletes the eval_cache row and re-grades). Shows a spinner while grading
 * and a done/failed chip after; onDone patches the dossier card in place.
 */
function ReevaluateButton({
  studentId,
  questionId,
  onDone,
}: {
  studentId: string;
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
        body: JSON.stringify({ student_id: studentId, question_id: questionId }),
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
