"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PromptView from "../shared/PromptView";
import InputsBox from "../shared/InputsBox";
import QuestionFieldView from "../class/QuestionField";
import type { ClientField, QuestionField, QuestionRow } from "@/lib/class/types";

// The Live Class tab (plan §6, DEFAULT tab): section picker (scope-filtered
// server-side) → question picker from the bank → preview → "Open N minutes";
// live monitor (countdown, tally, per-field responses, non-submitters,
// extend / close-now); Sessions table with per-session CSV download.
//
// Ported from in_class_work_app AdminLive.tsx. The QR/join overlay DIED with
// the multi-domain world (plan §3 — one domain now, students are signed in).
// Login/tab chrome lives in AdminShell; this component is only the tab body.

interface LiveInfo {
  session_id: string;
  section_id: string;
  title: string;
  slug: string | null;
  label: string | null;
  opened_at: string;
  closes_at: string;
}
interface AdminState {
  server_now: string;
  questions: QuestionRow[];
  live: LiveInfo | null;
}
interface SectionItem {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
}
interface SessionItem {
  id: string;
  section_id: string;
  title: string;
  label: string | null;
  opened_at: string;
  closed_at: string | null;
  live: boolean;
  submission_count: number;
}

// A pending "launch": a question (or a blank box) being previewed before opening.
type LaunchTarget = { mode: "question"; question: QuestionRow } | { mode: "blank" };

interface MonitorField {
  id: string;
  label: string;
  type: string;
  choices: { id: string; text: string }[] | null;
  correct_choice: string | null;
}
interface Monitor {
  fields: MonitorField[];
  section_id: string;
  submissions: {
    student_id: string;
    student_name: string;
    email: string | null;
    is_preview: boolean; // shown with a "(preview)" pill; excluded from counts/tally
    responses: Record<string, string>;
    submitted: boolean;
    updated_at: string;
  }[];
  submitted_count: number; // server-side: excludes preview submissions
  non_submitters: { student_id: string; name: string; email: string | null }[];
  roster_count: number; // server-side: excludes preview students
}

const PRESETS = [5, 10, 15, 30];

function fmtRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

function defaultRunLabel(slug: string): string {
  const d = new Date();
  const mm = (d.getMonth() + 1).toString().padStart(2, "0");
  const dd = d.getDate().toString().padStart(2, "0");
  return `${mm}-${dd}-${slug}`;
}

function McqTally({
  field,
  submissions,
}: {
  field: MonitorField;
  submissions: Monitor["submissions"];
}) {
  if (field.type !== "mcq" || !field.choices) return null;
  const counts = new Map<string, number>();
  let total = 0;
  for (const s of submissions) {
    const v = s.responses[field.id];
    if (v) {
      counts.set(v, (counts.get(v) ?? 0) + 1);
      total += 1;
    }
  }
  return (
    <div className="admin-tally">
      <div className="admin-tally-q">
        {field.label} <span className="muted small">({total} answered)</span>
      </div>
      {field.choices.map((c) => {
        const n = counts.get(c.id) ?? 0;
        const pct = total ? Math.round((n / total) * 100) : 0;
        const correct = field.correct_choice === c.id;
        return (
          <div key={c.id} className={`admin-tally-row${correct ? " correct" : ""}`}>
            <span className="admin-tally-label">
              {c.text}
              {correct ? " ✓" : ""}
            </span>
            <div className="admin-tally-bar-wrap">
              <div className="admin-tally-bar" style={{ width: `${pct}%` }} />
            </div>
            <span className="admin-tally-count">
              {n} ({pct}%)
            </span>
          </div>
        );
      })}
    </div>
  );
}

function toPreviewField(f: QuestionField): ClientField {
  return {
    id: f.id,
    type: f.type,
    label: f.label,
    required: f.required === true,
    size: f.type === "text" && (f.size === "short" || f.size === "long") ? f.size : null,
    choices: f.type === "mcq" ? (f.choices ?? []).map((c) => ({ id: c.id, text: c.text })) : null,
  };
}

export default function LiveClassTab({ scope }: { scope: string }) {
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [selectedSection, setSelectedSection] = useState<string>("");
  const [state, setState] = useState<AdminState | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const [launch, setLaunch] = useState<LaunchTarget | null>(null);
  const [launchMinutes, setLaunchMinutes] = useState<number>(5);
  const [launchLabel, setLaunchLabel] = useState<string>("");
  const [launchTitle, setLaunchTitle] = useState<string>("In-class response");
  const [notice, setNotice] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [now, setNow] = useState(Date.now());
  const clockOffset = useRef(0);

  const sectionLabelById = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of sections) m.set(s.id, s.label);
    return m;
  }, [sections]);

  const loadState = useCallback(async (section: string) => {
    const url = section
      ? `/api/admin/class/state?section=${encodeURIComponent(section)}`
      : "/api/admin/class/state";
    // Error + retry on failure (RosterTab pattern) — never an eternal Loading….
    let res: Response;
    try {
      res = await fetch(url, { cache: "no-store" });
    } catch {
      setLoadErr(true);
      return;
    }
    if (!res.ok) {
      setLoadErr(true);
      return;
    }
    setLoadErr(false);
    const d = (await res.json()) as AdminState & { sections?: SectionItem[] };
    clockOffset.current = Date.parse(d.server_now) - Date.now();
    setState(d);
    if (d.sections) {
      setSections(d.sections);
      setSelectedSection((cur) => {
        if (cur) return cur;
        const first = d.sections!.find((s) => s.instructor_id !== null) ?? d.sections![0];
        return first?.id ?? "";
      });
    }
  }, []);

  const loadSessions = useCallback(async () => {
    const res = await fetch("/api/admin/class/sessions", { cache: "no-store" });
    if (res.ok) setSessions(((await res.json()) as { sessions?: SessionItem[] }).sessions ?? []);
  }, []);

  const loadMonitor = useCallback(async (sessionId: string) => {
    const res = await fetch(
      `/api/admin/class/submissions?session=${encodeURIComponent(sessionId)}`,
      { cache: "no-store" }
    );
    if (res.ok) setMonitor((await res.json()) as Monitor);
  }, []);

  // Poll state + sessions, keyed on the selected section.
  useEffect(() => {
    void loadState(selectedSection);
    void loadSessions();
    const id = setInterval(() => {
      void loadState(selectedSection);
      void loadSessions();
    }, 5000);
    return () => clearInterval(id);
  }, [selectedSection, loadState, loadSessions]);

  // Poll the monitor while a session is live for the selected section.
  useEffect(() => {
    const sid = state?.live?.session_id;
    if (!sid) {
      setMonitor(null);
      return;
    }
    void loadMonitor(sid);
    const id = setInterval(() => void loadMonitor(sid), 4000);
    return () => clearInterval(id);
  }, [state?.live?.session_id, loadMonitor]);

  // 1s countdown tick.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const beginLaunch = (target: LaunchTarget) => {
    setNotice(null);
    if (target.mode === "question") {
      setLaunchMinutes(target.question.default_minutes);
      setLaunchLabel(defaultRunLabel(target.question.slug));
    } else {
      setLaunchMinutes(5);
      setLaunchLabel(defaultRunLabel("response"));
      setLaunchTitle("In-class response");
    }
    setLaunch(target);
  };

  const confirmOpen = async () => {
    if (!launch) return;
    if (!selectedSection) {
      setNotice("Pick a section first.");
      return;
    }
    if (
      state?.live &&
      !window.confirm("This closes the question currently open for this section. Continue?")
    ) {
      return;
    }
    const body =
      launch.mode === "question"
        ? {
            section_id: selectedSection,
            question_id: launch.question.id,
            minutes: launchMinutes,
            label: launchLabel.trim(),
          }
        : {
            section_id: selectedSection,
            blank: true,
            minutes: launchMinutes,
            label: launchLabel.trim(),
            title: launchTitle.trim(),
          };
    const res = await fetch("/api/admin/class/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setNotice("Could not open the question.");
      return;
    }
    setLaunch(null);
    setNotice(null);
    await loadState(selectedSection);
    await loadSessions();
  };

  const extend = async (minutes: number) => {
    await fetch("/api/admin/class/extend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section_id: selectedSection, minutes }),
    });
    await loadState(selectedSection);
  };

  const closeNow = async () => {
    if (!window.confirm("Close the question now? Students can no longer submit.")) return;
    await fetch("/api/admin/class/close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section_id: selectedSection }),
    });
    await loadState(selectedSection);
    await loadSessions();
  };

  const live = state?.live ?? null;
  const remaining = live ? Date.parse(live.closes_at) - (now + clockOffset.current) : 0;
  const activeQuestions = (state?.questions ?? []).filter((q) => !q.archived);

  if (!state) {
    if (loadErr) {
      return (
        <div className="card">
          <p className="admin-error" role="alert">
            Couldn&rsquo;t load the live-class state.
          </p>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void loadState(selectedSection)}
          >
            Try again
          </button>
        </div>
      );
    }
    return <p className="muted">Loading…</p>;
  }

  return (
    <>
      <div className="admin-controls">
        <label>
          Section
          <select
            value={selectedSection}
            onChange={(e) => {
              setSelectedSection(e.target.value);
              setMonitor(null);
            }}
          >
            {sections.length === 0 && <option value="">(no sections)</option>}
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
                {s.instructor_name ? ` — ${s.instructor_name}` : " — shared"}
              </option>
            ))}
          </select>
        </label>
        <span className="admin-scope-note">
          Scope: {scope} · each section has its own live question
        </span>
      </div>

      {notice && (
        <p className="admin-notice" role="status">
          {notice}
        </p>
      )}

      {/* Live banner + monitor */}
      {live ? (
        <div className="card admin-live-card">
          <div className="admin-spread">
            <h2>● Live: {live.title}</h2>
            <span className={`admin-timer${remaining <= 60000 ? " warning" : ""}`}>
              ⏱ {remaining <= 0 ? "expired" : fmtRemaining(remaining)}
            </span>
          </div>
          {live.label && (
            <p className="small muted">
              Run: <code>{live.label}</code>
            </p>
          )}
          <div className="admin-row">
            <span className="muted small">Extend:</span>
            <button type="button" className="btn btn-small" onClick={() => void extend(1)}>
              +1m
            </button>
            <button type="button" className="btn btn-small" onClick={() => void extend(2)}>
              +2m
            </button>
            <button type="button" className="btn btn-small" onClick={() => void extend(5)}>
              +5m
            </button>
            <button type="button" className="btn btn-small" onClick={() => void closeNow()}>
              Close now
            </button>
          </div>

          {monitor && (
            <div className="admin-monitor">
              <div className="admin-spread">
                {/* Polite live region: screen readers hear the tally move. */}
                <strong role="status" aria-live="polite">
                  {monitor.submitted_count} of {monitor.roster_count} responded
                </strong>
                <a
                  className="btn btn-small"
                  href={`/api/admin/class/export?session=${live.session_id}`}
                  download
                >
                  Export CSV
                </a>
              </div>

              {monitor.fields.some((f) => f.type === "mcq") && (
                <div className="admin-tallies">
                  {monitor.fields
                    .filter((f) => f.type === "mcq")
                    .map((f) => (
                      /* The tally EXCLUDES preview submissions — an instructor
                         testing the question must not skew the class read. */
                      <McqTally
                        key={f.id}
                        field={f}
                        submissions={monitor.submissions.filter((s) => !s.is_preview)}
                      />
                    ))}
                </div>
              )}

              <div className="admin-subs">
                {monitor.submissions.length === 0 && (
                  <p className="muted small">No submissions yet.</p>
                )}
                {monitor.submissions.map((s) => (
                  <div className="admin-sub" key={s.student_id}>
                    <div className="admin-spread">
                      <span className="admin-sub-name">
                        {s.student_name}
                        {s.is_preview && <span className="admin-pill preview">preview</span>}
                      </span>
                      <span className="small muted">{s.submitted ? "submitted" : "draft"}</span>
                    </div>
                    {monitor.fields.map((f) => (
                      <div key={f.id} className="admin-sub-resp">
                        <span className="muted small">{f.label}: </span>
                        {s.responses[f.id] ?? <span className="muted">—</span>}
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {monitor.non_submitters.length > 0 && (
                <p className="admin-nonsub small">
                  <strong>Not yet responded ({monitor.non_submitters.length}):</strong>{" "}
                  {monitor.non_submitters.map((n) => n.name).join(", ")}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          <p className="muted">
            No question is open for{" "}
            <strong>{sectionLabelById.get(selectedSection) ?? "this section"}</strong>. Pick one
            below to start collecting responses.
          </p>
        </div>
      )}

      {/* Open a question — preview & launch */}
      {launch ? (
        <div className="card admin-launch-card">
          <div className="admin-spread">
            <h2>
              {launch.mode === "blank"
                ? "Open a blank response box"
                : `Preview: ${launch.question.title}`}
            </h2>
            <button type="button" className="btn-link" onClick={() => setLaunch(null)}>
              ← Back
            </button>
          </div>
          <p className="small muted">
            Opening for <strong>{sectionLabelById.get(selectedSection) ?? selectedSection}</strong>.
            This is exactly what students will see. Nothing opens until you click{" "}
            <strong>Open for the class</strong>.
          </p>

          {/* Student-view preview: reuse the /class components + styles. */}
          <div className="work-area class-area admin-preview">
            {launch.mode === "blank" ? (
              <>
                <input
                  type="text"
                  value={launchTitle}
                  onChange={(e) => setLaunchTitle(e.target.value)}
                  placeholder="Heading students see (e.g. Discussion response)"
                  aria-label="Heading shown to students"
                  style={{ fontWeight: 700 }}
                />
                <p className="small muted">
                  You pose the question aloud; students type their answer in the box below.
                </p>
                <div className="stack">
                  <QuestionFieldView
                    field={{
                      id: "response",
                      type: "text",
                      label: "Your response",
                      required: true,
                      size: null,
                      choices: null,
                    }}
                    value=""
                    onChange={() => {}}
                    disabled
                  />
                </div>
              </>
            ) : (
              <>
                {launch.question.prompt.trim() && (
                  <div className="qcontent">
                    <PromptView text={launch.question.prompt} />
                  </div>
                )}
                {launch.question.inputs && <InputsBox md={launch.question.inputs} />}
                <div className="stack">
                  {launch.question.fields.map((f) => (
                    <QuestionFieldView
                      key={f.id}
                      field={toPreviewField(f)}
                      value=""
                      onChange={() => {}}
                      disabled
                    />
                  ))}
                </div>
              </>
            )}
          </div>

          <label>
            Run name (for your CSV &amp; records)
            <input
              type="text"
              value={launchLabel}
              onChange={(e) => setLaunchLabel(e.target.value)}
              placeholder="06-25-end-of-class-reflection"
            />
          </label>
          <p className="small muted">
            Pre-filled from today&apos;s date — edit it so each run is distinct (the same question
            can be used in different classes).
          </p>

          <label id="launch-time-limit">Time limit</label>
          <div className="admin-row" role="group" aria-labelledby="launch-time-limit">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                className={launchMinutes === p ? "btn btn-primary btn-small" : "btn btn-small"}
                onClick={() => setLaunchMinutes(p)}
              >
                {p}m
              </button>
            ))}
            <span className="muted small">or custom:</span>
            <input
              type="number"
              min={1}
              max={180}
              value={launchMinutes}
              onChange={(e) => setLaunchMinutes(Number(e.target.value))}
              style={{ width: 90 }}
              aria-label="Custom minutes"
            />
            <span className="muted small">min</span>
          </div>

          <div className="admin-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void confirmOpen()}
              disabled={
                !selectedSection ||
                !Number.isFinite(launchMinutes) ||
                launchMinutes < 1 ||
                launchMinutes > 180
              }
            >
              Open for the class ({Number.isFinite(launchMinutes) ? launchMinutes : "?"}m)
            </button>
            <button type="button" className="btn" onClick={() => setLaunch(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="card">
          <h2>Open a question</h2>
          <div className="admin-qlist-item blank">
            <div>
              <strong>Blank response box</strong>
              <span className="admin-pill">ad-hoc</span>
              <div className="small muted">
                Pose a question aloud; students answer in one open box.
              </div>
            </div>
            <button type="button" className="btn" onClick={() => beginLaunch({ mode: "blank" })}>
              Set up →
            </button>
          </div>
          {activeQuestions.length === 0 && (
            <p className="muted">
              No saved questions yet — add one in the Questions tab, or use the blank box above.
            </p>
          )}
          {activeQuestions.map((q) => (
            <div className="admin-qlist-item" key={q.id}>
              <div>
                <strong>{q.title}</strong>
                {q.fields.some((f) => f.type === "mcq") && (
                  <span className="admin-pill mcq">MCQ</span>
                )}
                <span className="admin-pill">
                  {q.fields.length} field{q.fields.length > 1 ? "s" : ""}
                </span>
                <span className="admin-pill">{q.default_minutes}m</span>
              </div>
              <button
                type="button"
                className="btn"
                onClick={() => beginLaunch({ mode: "question", question: q })}
              >
                Preview &amp; open →
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Past sessions / export */}
      <div className="card">
        <h2>Sessions &amp; export</h2>
        {sessions.length === 0 && <p className="muted">No sessions yet.</p>}
        {sessions.length > 0 && (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Opened</th>
                  <th>Section</th>
                  <th>Run name</th>
                  <th>Question</th>
                  <th>Responses</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {new Date(s.opened_at).toLocaleString()}
                      {s.live && <span className="admin-pill live">live</span>}
                    </td>
                    <td>{sectionLabelById.get(s.section_id) ?? s.section_id}</td>
                    <td>{s.label ? <code>{s.label}</code> : <span className="muted">—</span>}</td>
                    <td>{s.title}</td>
                    <td>{s.submission_count}</td>
                    <td>
                      <a
                        className="btn btn-small"
                        href={`/api/admin/class/export?session=${s.id}`}
                        download
                      >
                        CSV
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
