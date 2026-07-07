"use client";

import { useCallback, useEffect, useState } from "react";
import PromptView from "@/components/shared/PromptView";
import SignInCard from "@/components/shared/SignInCard";
import { CHECKIN_MESSAGE_MAX, type CheckinStatus } from "@/lib/me/limits";
import { quizHeading } from "@/lib/quiz/quizzes";
import { upcomingSession, type SessionRef } from "@/lib/hw/currentWeek";

// /me — the student HOME page (Peng, 2026-07-06 post-review restructure), in
// visit order: (1) the weekly check-in widget (three statuses + optional note
// + history), (2) ONE compact week/session reminder line (active week from
// /api/auth/me active_quiz + the current/upcoming session from /api/calendar,
// linking to /hw and /calendar — the due-item DETAIL lives on /hw, not here),
// (3) past progress: quizzes (committed items + AI feedback, expandable),
// in-class work (incl. end-of-session reflections), and the Repos section.
// The profile edit form moved to /profile (ProfilePage.tsx). Debug students
// (NULL email): the name stands in for the email, history works, and the repos
// section shows the §5d non-provisionable note. Signed out → the shared inline
// SignInCard.

// ---- payload types (mirroring the APIs, client-safe) ------------------------

interface Identity {
  name: string;
  email: string | null;
  section_id: string | null;
}

interface Checkin {
  status: CheckinStatus;
  message?: string;
  created_at: string;
}

interface Repo {
  kind: string;
  repo_full_name: string;
  repo_url: string;
  status: string;
}

interface ProfileResponse {
  ok?: boolean;
  checkins?: Checkin[];
  repos?: Repo[];
  provisionable?: boolean;
}

interface QuizReveal {
  is_correct: boolean | null;
  correct_choice: string | null;
  explanation: string | null;
  choice_explanations: Record<string, string> | null;
  ideal_answer: string | null;
  ai_evaluation: { feedback_markdown?: string } | null;
  eval_status: "none" | "pending" | "done" | "failed";
}

interface QuizItem {
  question: {
    id: string;
    type: "mcq" | "short_answer";
    prompt: string;
    choices: { id: string; text: string }[] | null;
    order_index: number;
    is_homework: boolean;
  };
  answer_text: string | null;
  selected_choice: string | null;
  is_committed: boolean;
  reveal: QuizReveal | null;
}

interface QuizAttempt {
  attempt_id: string;
  module: { quiz_number: number; label: string; required_count: number };
  homework_committed: number;
  pool_committed: number;
  pool_size: number;
  last_committed_at: string | null;
  items: QuizItem[];
}

interface ClassItem {
  session_id: string;
  title: string;
  label: string | null;
  opened_at: string;
  fields: {
    id: string;
    type: "text" | "mcq";
    label: string;
    choices: { id: string; text: string }[] | null;
  }[];
  responses: Record<string, string>;
  submitted_at: string | null;
}

export const CHECKIN_LABELS: Record<CheckinStatus, string> = {
  going_well: "Going well",
  getting_by: "Getting by",
  struggling: "Struggling",
};

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type AuthState = "loading" | "signin" | "authed";

export default function MePage() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [sectionLabel, setSectionLabel] = useState<string | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<{ quiz_number: number } | null>(null);
  const [session, setSession] = useState<SessionRef | null>(null);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [provisionable, setProvisionable] = useState(true);
  const [quizzes, setQuizzes] = useState<QuizAttempt[] | null>(null);
  const [classWork, setClassWork] = useState<ClassItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Per-section fetch failures — shown as "Couldn't load …" + retry, never
  // masked as an empty state ("Nothing yet" must mean genuinely nothing).
  // (The one-line week reminder is the exception: best-effort cosmetic copy,
  // it just goes partial/absent when its fetch fails.)
  const [sectionErrors, setSectionErrors] = useState({
    profile: false,
    quizzes: false,
    classWork: false,
  });

  const load = useCallback(async () => {
    setError(null);
    setSectionErrors({ profile: false, quizzes: false, classWork: false });
    try {
      const meRes = await fetch("/api/auth/me", { cache: "no-store" });
      if (meRes.status === 401) {
        setAuth("signin");
        return;
      }
      if (!meRes.ok) throw new Error(`me ${meRes.status}`);
      const me = (await meRes.json()) as {
        identity?: Identity;
        section_label?: string | null;
        active_quiz?: { quiz_number: number; heading: string } | null;
      };
      setIdentity(me.identity ?? null);
      setSectionLabel(me.section_label ?? null);
      setActiveQuiz(me.active_quiz ?? null);
      setAuth("authed");

      const [profRes, quizRes, classRes, calRes] = await Promise.all([
        fetch("/api/me/profile", { cache: "no-store" }),
        fetch("/api/quiz/history", { cache: "no-store" }),
        fetch("/api/class/history", { cache: "no-store" }),
        fetch("/api/calendar", { cache: "no-store" }),
      ]);
      if (profRes.ok) {
        const d = (await profRes.json()) as ProfileResponse;
        setCheckins(d.checkins ?? []);
        setRepos(d.repos ?? []);
        setProvisionable(d.provisionable ?? true);
      } else {
        setSectionErrors((s) => ({ ...s, profile: true }));
      }
      // Best-effort: the reminder line simply omits the session on failure.
      if (calRes.ok) {
        const d = (await calRes.json().catch(() => null)) as {
          rows?: SessionRef[];
        } | null;
        setSession(upcomingSession(d?.rows ?? [], new Date()));
      } else {
        setSession(null);
      }
      if (quizRes.ok) {
        const d = (await quizRes.json()) as { attempts?: QuizAttempt[] };
        setQuizzes(d.attempts ?? []);
      } else {
        setQuizzes(null);
        setSectionErrors((s) => ({ ...s, quizzes: true }));
      }
      if (classRes.ok) {
        const d = (await classRes.json()) as { submissions?: ClassItem[] };
        setClassWork(d.submissions ?? []);
      } else {
        setClassWork(null);
        setSectionErrors((s) => ({ ...s, classWork: true }));
      }
    } catch {
      setError("Couldn't load your page — check your connection and reload.");
      setAuth("authed");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (auth === "loading") {
    return (
      <p className="sr-only" role="status">
        Loading…
      </p>
    );
  }

  if (auth === "signin") {
    return (
      <>
        <h1>My page</h1>
        <p className="lede">
          Sign in to check in, see your week, and everything you&rsquo;ve done so far.
        </p>
        <SignInCard onSignedIn={() => void load()} />
      </>
    );
  }

  return (
    <>
      <div className="me-head">
        <h1>My page</h1>
        {identity && (
          <p className="me-who">
            {identity.name}
            {/* Debug students have no email — the name stands alone (§5d). */}
            {identity.email ? <> · {identity.email}</> : null}
            {sectionLabel ? <> · {sectionLabel}</> : null}
          </p>
        )}
      </div>

      {error && <p className="me-error">{error}</p>}

      {sectionErrors.profile && (
        <SectionLoadError
          what="your check-ins and repos"
          onRetry={() => void load()}
        />
      )}

      {/* The check-in FORM doesn't depend on the profile GET — it must stay
          usable even when that fetch failed (only the history list comes from
          the profile payload, and the error card above covers that). */}
      <CheckinCard checkins={checkins} onCheckedIn={(list) => setCheckins(list)} />

      <WeekLine quizNumber={activeQuiz?.quiz_number ?? null} session={session} />

      {sectionErrors.quizzes ? (
        <SectionLoadError what="your quiz history" onRetry={() => void load()} />
      ) : (
        <QuizHistory attempts={quizzes} />
      )}

      {sectionErrors.classWork ? (
        <SectionLoadError what="your in-class work" onRetry={() => void load()} />
      ) : (
        <ClassHistory items={classWork} />
      )}

      {!sectionErrors.profile && <ReposCard repos={repos} provisionable={provisionable} />}
    </>
  );
}

// ---------------------------------------------------------------------------
/** A section that failed to load: honest error + retry (never an empty state). */
function SectionLoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <section className="card me-card">
      <p className="me-error" role="alert">
        Couldn&rsquo;t load {what} — check your connection.
      </p>
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </section>
  );
}

// ---------------------------------------------------------------------------
/**
 * The ONE-line week/session reminder (Peng's spec): "Week 1 · Session 3 —
 * Mon 8/31", linking to /hw and /calendar. The due-item DETAIL stays on /hw —
 * this line only orients. Renders nothing when neither half is known (no
 * active module AND no upcoming session — e.g. pre-term or the debug section).
 */
function WeekLine({
  quizNumber,
  session,
}: {
  quizNumber: number | null;
  session: SessionRef | null;
}) {
  if (quizNumber === null && session === null) return null;
  return (
    <p className="me-week-line">
      <span className="me-week-now">
        {quizNumber !== null && <>Week {quizNumber}</>}
        {quizNumber !== null && session && <> · </>}
        {session && (
          <>
            Session {session.session_label} — {session.date_text}
          </>
        )}
      </span>
      <span className="me-week-links">
        <a href="/hw">This week&rsquo;s homework &rarr;</a> ·{" "}
        <a href="/calendar">calendar</a>
      </span>
    </p>
  );
}

// ---------------------------------------------------------------------------
function CheckinCard({
  checkins,
  onCheckedIn,
}: {
  checkins: Checkin[];
  onCheckedIn: (list: Checkin[]) => void;
}) {
  const [status, setStatus] = useState<CheckinStatus | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) {
      setNote("Pick one of the three first.");
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/me/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, message: message || undefined }),
      });
      const d = (await res.json().catch(() => null)) as { checkins?: Checkin[] } | null;
      if (res.ok && d?.checkins) {
        onCheckedIn(d.checkins);
        setStatus(null);
        setMessage("");
        setNote("Thanks — noted ✓");
      } else if (res.status === 429) {
        setNote("Easy there — give it a moment and try again.");
      } else {
        setNote("Couldn't send — try again.");
      }
    } catch {
      setNote("Couldn't send — try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card me-card" id="checkin" aria-label="Check in">
      <h2>How&rsquo;s the course going?</h2>
      <p className="me-sub">
        A quick pulse for your instructor — check in whenever things change.
      </p>
      <form onSubmit={submit}>
        <div className="me-checkin-choices" role="radiogroup" aria-label="How is it going?">
          {(Object.keys(CHECKIN_LABELS) as CheckinStatus[]).map((s) => (
            <button
              key={s}
              type="button"
              className={`me-checkin-choice ${s}${status === s ? " selected" : ""}`}
              aria-pressed={status === s}
              onClick={() => setStatus(s)}
            >
              {CHECKIN_LABELS[s]}
            </button>
          ))}
        </div>
        <textarea
          className="me-checkin-msg"
          value={message}
          maxLength={CHECKIN_MESSAGE_MAX}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Optional note — what's working, what's rough?"
        />
        <div className="me-form-foot">
          <button type="submit" disabled={busy || !status}>
            {busy ? "Sending…" : "Check in"}
          </button>
          {note && <span className="me-note" role="status">{note}</span>}
        </div>
      </form>

      {checkins.length > 0 && (
        <ul className="me-checkin-history">
          {checkins.map((c, i) => (
            <li key={`${c.created_at}-${i}`} className={`me-checkin-row ${c.status}`}>
              <span className={`me-status-dot ${c.status}`} aria-hidden="true" />
              <span className="me-checkin-what">
                <strong>{CHECKIN_LABELS[c.status]}</strong>
                {c.message ? <> — {c.message}</> : null}
              </span>
              <span className="me-checkin-when">{formatWhen(c.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
function QuizHistory({ attempts }: { attempts: QuizAttempt[] | null }) {
  const list = attempts === null ? null : [...attempts].sort(
    (a, b) => b.module.quiz_number - a.module.quiz_number
  );
  return (
    <section className="card me-card" aria-label="Past quizzes">
      <h2>Past practice quizzes</h2>
      {list === null && <p className="muted">Loading…</p>}
      {list !== null && list.length === 0 && (
        <p className="muted">
          Nothing yet — your quiz history appears here after you open your first{" "}
          <a href="/quiz">practice quiz</a>.
        </p>
      )}
      {list !== null &&
        list.map((a) => (
          <details key={a.attempt_id} className="me-history-item">
            <summary>
              {/* quizHeading de-dupes labels that already start "Quiz N — "
                  (the seed labels do) — never hand-compose this heading. */}
              <strong>{quizHeading(a.module.quiz_number, a.module.label)}</strong>
              <span className="me-history-meta">
                {a.homework_committed}/{a.module.required_count} homework ·{" "}
                {a.pool_committed} committed
                {a.last_committed_at ? <> · {formatWhen(a.last_committed_at)}</> : null}
              </span>
            </summary>
            {a.items.length === 0 ? (
              <p className="muted">No committed answers on this quiz.</p>
            ) : (
              a.items.map((it, i) => <QuizItemView key={it.question.id} item={it} n={i + 1} />)
            )}
          </details>
        ))}
    </section>
  );
}

function QuizItemView({ item, n }: { item: QuizItem; n: number }) {
  const q = item.question;
  const r = item.reveal;
  return (
    <div className="me-quiz-item">
      <p className="me-quiz-kicker">
        {n}. {q.type === "mcq" ? "Multiple choice" : "Short answer"}
        {q.is_homework ? "" : " · extra practice"}
        {q.type === "mcq" && r && (
          <span className={`me-verdict ${r.is_correct ? "good" : "bad"}`}>
            {r.is_correct ? "Correct" : "Incorrect"}
          </span>
        )}
      </p>
      {/* .qcontent scopes the pre/table scroll rules — fenced code blocks
          scroll in place instead of stretching the page (quiz.css). */}
      <div className="me-quiz-prompt qcontent">
        <PromptView text={q.prompt} />
      </div>
      {q.type === "mcq" ? (
        <>
          <p className="me-answer">
            <span className="muted">Your answer:</span>{" "}
            {choiceText(q.choices, item.selected_choice) ?? "(not answered)"}
          </p>
          {r && r.is_correct === false && (
            <p className="me-answer">
              <span className="muted">Correct answer:</span>{" "}
              {choiceText(q.choices, r.correct_choice) ?? r.correct_choice}
            </p>
          )}
          {r?.explanation && (
            <p className="me-answer">
              <span className="muted">Why:</span> {r.explanation}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="me-answer">
            <span className="muted">Your answer:</span>
          </p>
          <p className="me-answer-text">{item.answer_text || "(not answered)"}</p>
          {r?.eval_status === "done" && r.ai_evaluation?.feedback_markdown && (
            <div className="me-ai-feedback qcontent">
              <PromptView text={r.ai_evaluation.feedback_markdown} />
            </div>
          )}
          {r?.ideal_answer && (
            <details className="me-model-answer">
              <summary>Model answer</summary>
              <div className="qcontent">
                <PromptView text={r.ideal_answer} />
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function choiceText(
  choices: { id: string; text: string }[] | null,
  id: string | null
): string | null {
  if (!id) return null;
  const c = (choices ?? []).find((c) => c.id === id);
  return c ? `(${c.id}) ${c.text}` : id;
}

// ---------------------------------------------------------------------------
function ClassHistory({ items }: { items: ClassItem[] | null }) {
  return (
    <section className="card me-card" aria-label="In-class work">
      <h2>In-class work</h2>
      {items === null && <p className="muted">Loading…</p>}
      {items !== null && items.length === 0 && (
        <p className="muted">
          Nothing yet — your <a href="/class">in-class</a> answers appear here after your
          first live question.
        </p>
      )}
      {items !== null &&
        items.map((s) => (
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
              const shown =
                f.type === "mcq" ? choiceText(f.choices, raw || null) ?? "(no answer)" : raw || "(no answer)";
              return (
                <div key={f.id} className="me-class-field">
                  <p className="me-answer">
                    <span className="muted">{f.label}</span>
                  </p>
                  <p className="me-answer-text">{shown}</p>
                </div>
              );
            })}
          </details>
        ))}
    </section>
  );
}

// ---------------------------------------------------------------------------
function ReposCard({
  repos,
  provisionable,
}: {
  repos: Repo[];
  provisionable: boolean;
}) {
  return (
    <section className="card me-card" aria-label="Your repos">
      <h2>Your repos</h2>
      {!provisionable && (
        <p className="me-sub">
          This is a debug account without a USC email, so course repos can&rsquo;t be
          created for it.
        </p>
      )}
      {provisionable && repos.length === 0 && (
        <p className="muted">
          No repos yet — your week-1 repo appears here after you finish{" "}
          <a href="/setup">setup</a>.
        </p>
      )}
      {repos.length > 0 && (
        <ul className="me-repos">
          {repos.map((r) => (
            <li key={r.kind}>
              <a href={r.repo_url} target="_blank" rel="noreferrer">
                <code>{r.repo_full_name}</code>
              </a>
              <span className="me-history-meta"> · week {r.kind.slice(0, 2)}</span>
              {r.status !== "invited" && (
                <span className="me-repo-status"> · {r.status}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
