"use client";

import { useMemo, useState } from "react";
import PromptView from "@/components/shared/PromptView";
import SignInCard from "@/components/shared/SignInCard";
import FreeTextNotice from "@/components/shared/FreeTextNotice";
import { useApiGet } from "@/components/shared/useApiGet";
import { useAccountAuth } from "@/components/shared/useAccountAuth";
import { formatWhen } from "@/components/shared/format";
import PartList from "@/components/shared/quiz-parts/PartView";
import { maskCode } from "@/lib/core/maskCode";
import { isTermEndingSoon } from "@/lib/core/term";
import { CHECKIN_LABELS, CHECKIN_MESSAGE_MAX, type CheckinStatus } from "@/lib/me/limits";
import { quizHeading } from "@/lib/quiz/quizzes";
import type { ClientItem } from "@/lib/quiz/types";
import { upcomingSession, type SessionRef } from "@/lib/hw/currentWeek";

// /me — the student HOME page (FERPA de-identification plan §4.3), in visit
// order: (1) the ACCOUNT CARD — the public HANDLE (big, copyable) + the secret
// masked access code with Reveal; (2) an instructor-note banner when set; (3)
// the weekly check-in widget (three statuses + optional note + history, carrying
// the shared free-text notice); (4) ONE compact week/session reminder line;
// (5) past progress: quizzes + in-class work. The in-app profile survey and the
// per-student repos section are GONE (profile → Brightspace; shared clone repos
// live on /hw now). Signed out → the shared inline SignInCard.

// ---- payload types (mirroring the APIs, client-safe) ------------------------

interface Checkin {
  status: CheckinStatus;
  message?: string;
  created_on: string; // Pacific DATE — no time-of-day
}

// Quiz history items arrive in the canonical client shape (parts model) —
// rendered via the SAME shared per-part reveal components as /quiz itself.
type QuizItem = ClientItem;

interface QuizAttempt {
  attempt_id: string;
  module: { quiz_number: number; label: string; required_count: number };
  homework_committed: number;
  pool_committed: number;
  pool_size: number;
  last_committed_on: string | null; // Pacific DATE — no time-of-day
  items: QuizItem[];
}

export interface ClassItem {
  session_id: string;
  title: string;
  label: string | null;
  // opened_at is a KEPT icw_sessions timestamp (instructor-action row — plan
  // §2.5); rendered date-only via formatWhen. Draft-vs-submitted is a boolean now.
  opened_at: string;
  fields: {
    id: string;
    type: "text" | "mcq" | "code";
    label: string;
    choices: { id: string; text: string }[] | null;
  }[];
  responses: Record<string, string>;
  submitted: boolean;
}

export default function MePage() {
  const auth = useAccountAuth();
  // The section fetches wait for a confirmed sign-in (null url = idle).
  const ready = !auth.loading && !auth.signedOut && auth.error === null;
  // Per-section fetch failures — shown as "Couldn't load …" + retry, never
  // masked as an empty state ("Nothing yet" must mean genuinely nothing).
  const checkinQ = useApiGet<{ ok?: boolean; checkins?: Checkin[] }>(
    ready ? "/api/me/checkin" : null
  );
  const quizQ = useApiGet<{ ok?: boolean; attempts?: QuizAttempt[] }>(
    ready ? "/api/quiz/history" : null
  );
  const classQ = useApiGet<{ ok?: boolean; submissions?: ClassItem[] }>(
    ready ? "/api/class/history" : null
  );
  const calQ = useApiGet<{ ok?: boolean; rows?: SessionRef[] }>(
    ready ? "/api/calendar" : null
  );

  const identity = auth.identity;
  const sectionLabel = auth.sectionLabel;
  const checkins = checkinQ.data?.checkins ?? [];
  // null = still loading (the sections render "Loading…", never a fake empty).
  const quizzes = quizQ.data ? quizQ.data.attempts ?? [] : null;
  const classWork = classQ.data ? classQ.data.submissions ?? [] : null;
  // Best-effort: the reminder line simply omits the session on failure.
  const calRows = calQ.data?.rows;
  const session = useMemo(
    () => upcomingSession(calRows ?? [], new Date()),
    [calRows]
  );
  const activeQuizNumber = auth.activeQuiz?.quiz_number ?? null;
  const currentAttempt =
    activeQuizNumber === null
      ? null
      : (quizzes ?? []).find((a) => a.module.quiz_number === activeQuizNumber) ?? null;
  const practiceDone =
    currentAttempt !== null &&
    currentAttempt.homework_committed >= currentAttempt.module.required_count;
  const error = auth.error
    ? "Couldn't load your page — check your connection and reload."
    : null;

  if (auth.loading) {
    return (
      <p className="sr-only" role="status">
        Loading…
      </p>
    );
  }

  if (auth.signedOut) {
    return (
      <>
        <h1>My page</h1>
        <p className="lede">
          Sign in to check in, see your week, and everything you&rsquo;ve done so far.
        </p>
        <SignInCard onSignedIn={() => void auth.retry()} />
      </>
    );
  }

  return (
    <>
      <div className="me-head">
        <h1>My page</h1>
        {identity && (
          <p className="me-who">
            {identity.handle}
            {sectionLabel ? <> · {sectionLabel}</> : null}
          </p>
        )}
      </div>

      {error && <p className="me-error">{error}</p>}

      {identity && <AccountCard handle={identity.handle} />}

      <InstructorNoteBanner note={identity?.instructor_note ?? null} />

      {checkinQ.error && (
        <SectionLoadError
          what="your check-ins"
          onRetry={() => void checkinQ.retry()}
        />
      )}

      {/* The check-in FORM doesn't depend on the check-in GET — it stays usable
          even when that fetch failed (only the history list comes from it, and
          the error card above covers that). */}
      <CheckinCard
        checkins={checkins}
        onCheckedIn={(list) =>
          checkinQ.setData((d) => ({ ...(d ?? { ok: true }), checkins: list }))
        }
      />

      <WeekLine
        quizNumber={auth.activeQuiz?.quiz_number ?? null}
        session={session}
        practiceDone={practiceDone}
      />

      {quizQ.error ? (
        <SectionLoadError what="your quiz history" onRetry={() => void quizQ.retry()} />
      ) : (
        <QuizHistory attempts={quizzes} />
      )}

      {classQ.error ? (
        <SectionLoadError what="your in-class work" onRetry={() => void classQ.retry()} />
      ) : (
        <ClassHistory items={classWork} />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
/**
 * The account card (plan §4.3): the public HANDLE shown big + click-to-copy
 * with a PUBLIC badge and the purpose sentence, plus the masked secret access
 * code with a Reveal button (fetched on demand via /api/auth/my-code) and a
 * SECRET badge. Handle = username (safe to share); code = password (never).
 */
export function AccountCard({ handle }: { handle: string }) {
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState<string | null>(null); // transient only
  const [revealed, setRevealed] = useState(false);

  const copyHandle = async () => {
    try {
      await navigator.clipboard.writeText(handle);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* it's visible on screen anyway */
    }
  };

  const toggleReveal = async () => {
    if (revealed) {
      setRevealed(false);
      return;
    }
    let c = code;
    if (!c) {
      try {
        const r = await fetch("/api/auth/my-code", { cache: "no-store" });
        if (r.ok) c = ((await r.json()) as { code?: string | null }).code ?? null;
      } catch {
        /* ignore */
      }
      if (c) setCode(c);
    }
    if (c) setRevealed(true);
  };

  return (
    <section className="card me-card me-account-card" aria-label="Your account">
      <div className="me-account-handle">
        <span className="me-badge public">
          <span aria-hidden="true">🔓</span> Public
        </span>
        <button
          type="button"
          className="me-handle-big"
          onClick={() => void copyHandle()}
          title="Copy your handle"
        >
          {handle}
          <span className="me-copy-hint">{copied ? "Copied ✓" : "Copy"}</span>
        </button>
        <p className="me-sub">
          This is your name in this app — read it to your instructor at office
          hours; it&rsquo;s safe to share.
        </p>
      </div>

      <div className="me-account-code">
        <span className="me-badge secret">
          <span aria-hidden="true">🔒</span> Secret
        </span>
        <span className="me-code-label">Access code</span>
        <span className="me-code-row">
          <code className="me-code-value">
            {revealed && code ? code : maskCode("XXXXXXXXXXXX")}
          </code>
          <button type="button" className="me-code-btn" onClick={() => void toggleReveal()}>
            {revealed ? "Hide" : "Reveal"}
          </button>
        </span>
        <p className="me-sub">
          Your password for this app — keep it to yourself. Lost it? It&rsquo;s in
          your USC email (subject &ldquo;DSO-576 access code&rdquo;).
        </p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
/** The instructor-note banner (plan §4.3): shown only when the note is set. */
export function InstructorNoteBanner({ note }: { note: string | null }) {
  if (!note) return null;
  return (
    <section className="card me-card me-note-banner" aria-label="A note from your instructor">
      <h2>A note from your instructor</h2>
      <p>{note}</p>
    </section>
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
 * The ONE-line week/session reminder: "Week 1 · Session 3 — Mon 8/31", linking
 * to /hw and /calendar. The due-item DETAIL stays on /hw — this line only
 * orients. Renders nothing when neither half is known.
 */
function WeekLine({
  quizNumber,
  session,
  practiceDone = false,
}: {
  quizNumber: number | null;
  session: SessionRef | null;
  practiceDone?: boolean;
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
        {practiceDone && (
          <>
            {" · "}
            <span className="good">Week&rsquo;s practice complete ✓ — recorded for participation</span>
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
export function CheckinCard({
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
        <FreeTextNotice />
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
            <li key={`${c.created_on}-${i}`} className={`me-checkin-row ${c.status}`}>
              <span className={`me-status-dot ${c.status}`} aria-hidden="true" />
              <span className="me-checkin-what">
                <strong>{CHECKIN_LABELS[c.status]}</strong>
                {c.message ? <> — {c.message}</> : null}
              </span>
              <span className="me-checkin-when">{formatWhen(c.created_on)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
export function QuizHistory({ attempts }: { attempts: QuizAttempt[] | null }) {
  const list = attempts === null ? null : [...attempts].sort(
    (a, b) => b.module.quiz_number - a.module.quiz_number
  );
  return (
    <section className="card me-card" aria-label="Past quizzes">
      <h2>Past practice quizzes</h2>
      {/* "Not an archive" honesty (plan §2.4): this app is not a backup. */}
      <p className="me-sub me-archive-note">
        Your work here isn&rsquo;t backed up and is deleted after the term — use
        Download to keep copies.
      </p>
      {/* Final-week download nudge (plan §2.4): only inside the last ~2 weeks. */}
      {isTermEndingSoon() && (
        <p className="me-sub me-archive-note me-term-ending" role="status">
          The term is ending — download your quiz work if you want to keep it;
          everything here is deleted after the term.
        </p>
      )}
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
                {a.homework_committed}/{a.module.required_count} required practice ·{" "}
                {a.pool_committed} committed
                {a.last_committed_on ? <> · {formatWhen(a.last_committed_on)}</> : null}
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

/** Verdict badge policy (§4): a bare Correct/Incorrect ONLY for auto-only
 *  questions; hybrids show "Auto parts n/m" + the open-part status. Exported
 *  for the parts-era history render test. */
export function QuizItemView({ item, n }: { item: QuizItem; n: number }) {
  const q = item.question;
  const r = item.reveal;
  const autoOnly = r !== null && r.auto_parts_total > 0 && !r.has_open_parts;
  return (
    <div className="me-quiz-item">
      <p className="me-quiz-kicker">
        {n}. {q.title}
        {q.is_homework ? "" : " · extra practice"}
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
        {r?.eval_status === "pending" && <span className="me-verdict">AI feedback pending</span>}
        {r?.eval_status === "failed" && <span className="me-verdict bad">AI feedback failed</span>}
      </p>
      {/* .qcontent scopes the pre/table scroll rules — fenced code blocks
          scroll in place instead of stretching the page (quiz.css). */}
      <div className="me-quiz-prompt qcontent">
        <PromptView text={q.prompt} />
      </div>
      {/* The SAME shared per-part reveal components as /quiz (no parallel switch). */}
      <PartList qid={q.id} parts={q.parts} answers={item.answers} reveal={r} />
      {r?.eval_status === "done" && r.ai_evaluation?.feedback_markdown && (
        <div className="me-ai-feedback qcontent">
          <PromptView text={r.ai_evaluation.feedback_markdown} />
        </div>
      )}
      {r?.explanation && (
        <details className="me-model-answer">
          <summary>Walkthrough</summary>
          <div className="qcontent">
            <PromptView text={r.explanation} />
          </div>
        </details>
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
/** Exported for the class-history render test (like QuizItemView above). */
export function ClassHistory({ items }: { items: ClassItem[] | null }) {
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
                {s.submitted ? " · submitted" : " · draft"}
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
                  {/* Code drafts render as a mono block so they copy out cleanly. */}
                  {f.type === "code" && raw ? (
                    <pre className="me-answer-text class-code-resp">{raw}</pre>
                  ) : (
                    <p className="me-answer-text">{shown}</p>
                  )}
                </div>
              );
            })}
          </details>
        ))}
    </section>
  );
}
