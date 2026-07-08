"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { markdownComponents } from "@/components/shared/PromptView";
import InputsBox from "@/components/shared/InputsBox";
import { useApiGet } from "@/components/shared/useApiGet";
import { useAdaptivePoll } from "@/components/shared/useAdaptivePoll";
import { fmtRemaining, useLiveCountdown, useServerClock } from "@/components/shared/useServerClock";

// /admin/projector (Peng's "like Poll Everywhere, but simple" verdict): the
// ANONYMOUS projected view of the live in-class question. Big type, high
// contrast, a response count, a countdown, and — behind two explicit OFF-by-
// default toggles — the per-choice tally bars ("Show results") and the correct
// choice highlight ("Reveal answer"). NEVER a student name or response text:
// open-ended fields show only an answered count. Data comes from the admin-
// only GET /api/admin/class/projector (adaptive poll, the Live Class tab's
// idiom — no websockets).

interface ChoiceTally {
  id: string;
  text: string;
  count: number;
}

interface FieldTally {
  id: string;
  label: string;
  type: "text" | "mcq";
  answered: number;
  choices: ChoiceTally[] | null;
  correct_choice: string | null;
}

interface ProjectorPayload {
  ok: boolean;
  server_now: string;
  section_id: string | null;
  sections: { id: string; label: string }[];
  live: {
    session_id: string;
    title: string;
    prompt: string;
    inputs: string | null;
    label: string | null;
    opened_at: string;
    closes_at: string;
    responded: number;
    fields: FieldTally[];
  } | null;
}

// Adaptive cadence (docs/ARCHITECTURE.md §3 "Live-class polling"): 5s while a
// question is live, 15s while there's nothing to project, hidden-tab pause.
const POLL_LIVE_MS = 5000;
const POLL_IDLE_MS = 15_000;

/** A / B / C … choice letters (authored order). */
function choiceLetter(i: number): string {
  return String.fromCharCode(65 + (i % 26));
}

export default function ProjectorView({ initialSection }: { initialSection: string | null }) {
  const [section, setSection] = useState<string | null>(initialSection);
  const [showResults, setShowResults] = useState(false);
  const [revealAnswer, setRevealAnswer] = useState(false);

  const url = `/api/admin/class/projector${
    section ? `?section=${encodeURIComponent(section)}` : ""
  }`;
  const q = useApiGet<ProjectorPayload>(url);
  const { data, error, retry } = q;

  // Adaptive poll: useApiGet already loads on mount and on section change, so
  // the loop owns only the repeats (immediate: false). retry() is stable.
  useAdaptivePoll(() => void retry(), {
    enabled: true,
    live: Boolean(data?.live),
    liveMs: POLL_LIVE_MS,
    idleMs: POLL_IDLE_MS,
    immediate: false,
  });

  // Server-authoritative 1s countdown (shared hook; offset from server_now).
  const clock = useServerClock(data?.server_now ?? null);
  const remaining = useLiveCountdown(clock, data?.live?.closes_at ?? null) ?? 0;

  // Lock in the server's default section pick so the picker reflects it and
  // later polls don't hop sections if another section goes live.
  useEffect(() => {
    if (section === null && data?.section_id) setSection(data.section_id);
  }, [section, data?.section_id]);

  // Full-screen mode: the global top bar is chrome the projector doesn't need.
  useEffect(() => {
    document.body.classList.add("projector-mode");
    return () => document.body.classList.remove("projector-mode");
  }, []);

  // Fresh question ⇒ toggles back to their safe OFF defaults.
  const sessionId = data?.live?.session_id ?? null;
  const prevSession = useRef<string | null>(null);
  useEffect(() => {
    if (sessionId !== prevSession.current) {
      prevSession.current = sessionId;
      setShowResults(false);
      setRevealAnswer(false);
    }
  }, [sessionId]);

  const pickSection = (id: string) => {
    setSection(id);
    setShowResults(false);
    setRevealAnswer(false);
    // Keep the URL shareable/reload-safe without a navigation.
    window.history.replaceState(null, "", `/admin/projector?section=${encodeURIComponent(id)}`);
  };

  if (error && error.status === 401) {
    return (
      <div className="projector">
        <div className="projector-empty">
          <h1>Instructor sign-in required</h1>
          <p>
            Sign in on the <a href="/admin">admin console</a>, then reload this page.
          </p>
        </div>
      </div>
    );
  }
  if (error && error.status === 403) {
    return (
      <div className="projector">
        <div className="projector-empty">
          <h1>Not your section</h1>
          <p>
            That section isn&rsquo;t in your scope. Back to the{" "}
            <a href="/admin">admin console</a>.
          </p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="projector">
        <p className="sr-only" role="status">
          Loading…
        </p>
      </div>
    );
  }

  const live = data.live;

  const picker = data.sections.length > 1 && (
    <label className="projector-picker">
      <span className="sr-only">Section</span>
      <select
        value={section ?? data.section_id ?? ""}
        onChange={(e) => pickSection(e.target.value)}
      >
        {data.sections.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );

  if (!live) {
    return (
      <div className="projector">
        <div className="projector-empty">
          <h1>No live question</h1>
          <p>
            Open one from the <a href="/admin">Live Class tab</a> and it appears here.
          </p>
          {picker}
        </div>
      </div>
    );
  }

  return (
    <div className="projector">
      <header className="projector-bar">
        <div className="projector-meta">
          {picker}
          <span className="projector-count" aria-live="polite">
            <strong>{live.responded}</strong> responded
          </span>
        </div>
        <div className="projector-toggles">
          <button
            type="button"
            className={`projector-toggle${showResults ? " on" : ""}`}
            aria-pressed={showResults}
            onClick={() => {
              setShowResults((v) => {
                if (v) setRevealAnswer(false); // hiding results re-hides the answer
                return !v;
              });
            }}
          >
            Show results
          </button>
          <button
            type="button"
            className={`projector-toggle${revealAnswer ? " on" : ""}`}
            aria-pressed={revealAnswer}
            onClick={() => {
              setRevealAnswer((v) => {
                if (!v) setShowResults(true); // revealing implies showing the tally
                return !v;
              });
            }}
          >
            Reveal answer
          </button>
        </div>
        <span
          className={`projector-timer${remaining <= 60_000 ? " warning" : ""}`}
          aria-live="off"
        >
          ⏱ {remaining <= 0 ? "Time's up" : fmtRemaining(remaining)}
        </span>
      </header>

      <h1 className="projector-title">{live.title}</h1>
      {live.prompt && (
        <div className="projector-prompt qcontent">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {live.prompt}
          </ReactMarkdown>
        </div>
      )}
      {live.inputs && <InputsBox md={live.inputs} />}

      <div className="projector-fields">
        {live.fields.map((f) => (
          <section key={f.id} className="projector-field">
            {(live.fields.length > 1 || f.type === "mcq") && (
              <h2 className="projector-field-label">{f.label}</h2>
            )}
            {f.type === "mcq" && f.choices ? (
              <ol className="projector-choices">
                {f.choices.map((c, i) => {
                  const max = Math.max(1, ...f.choices!.map((x) => x.count));
                  const correct = revealAnswer && f.correct_choice === c.id;
                  return (
                    <li
                      key={c.id}
                      className={`projector-choice${correct ? " correct" : ""}`}
                    >
                      <span className="projector-choice-letter" aria-hidden="true">
                        {choiceLetter(i)}
                      </span>
                      <span className="projector-choice-text">
                        {c.text}
                        {correct && <span className="projector-correct-mark"> ✓</span>}
                      </span>
                      {showResults && (
                        <span className="projector-choice-tally">
                          <span className="projector-bar-wrap">
                            <span
                              className="projector-bar"
                              style={{ width: `${(c.count / max) * 100}%` }}
                            />
                          </span>
                          <span className="projector-bar-count">{c.count}</span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="projector-text-field">
                Written response
                {showResults && (
                  <span className="projector-text-count">
                    {" "}
                    — <strong>{f.answered}</strong> answered
                  </span>
                )}
              </p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
