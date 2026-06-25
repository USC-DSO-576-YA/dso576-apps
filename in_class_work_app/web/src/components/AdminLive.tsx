"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QuestionManager from "./QuestionManager";
import CourseNav from "./CourseNav";
import PromptView from "./PromptView";
import InputsBox from "./InputsBox";
import QuestionFieldView from "./QuestionField";
import type { ClientField, QuestionField, QuestionRow } from "@/lib/types";

interface LiveInfo {
  session_id: string;
  title: string;
  slug: string | null;
  label: string | null;
  opened_at: string;
  closes_at: string;
}
interface AdminState {
  server_now: string;
  roster_size: number;
  questions: QuestionRow[];
  live: LiveInfo | null;
}
interface SessionItem {
  id: string;
  title: string;
  label: string | null;
  opened_at: string;
  closed_at: string | null;
  live: boolean;
  submission_count: number;
}

// A pending "launch": a question (or a blank box) being previewed before opening.
type LaunchTarget =
  | { mode: "question"; question: QuestionRow }
  | { mode: "blank" };
interface MonitorField {
  id: string;
  label: string;
  type: string;
  choices: { id: string; text: string }[] | null;
  correct_choice: string | null;
}
interface Monitor {
  fields: MonitorField[];
  submissions: { student_name: string; student_id: string | null; cohort: string | null; responses: Record<string, string>; submitted: boolean; updated_at: string }[];
  submitted_count: number;
  roster_size: number;
  missing: string[];
}

const PRESETS = [5, 10, 15, 30];

function fmtRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

// A readable, mostly-unique default run name, e.g. "06-25-end-of-class-reflection".
function defaultRunLabel(slug: string): string {
  const d = new Date();
  const mm = (d.getMonth() + 1).toString().padStart(2, "0");
  const dd = d.getDate().toString().padStart(2, "0");
  return `${mm}-${dd}-${slug}`;
}

// Live tally for one MCQ field: count per choice + % bars, correct one in green.
function McqTally({ field, submissions }: { field: MonitorField; submissions: Monitor["submissions"] }) {
  if (field.type !== "mcq" || !field.choices) return null;
  const counts = new Map<string, number>();
  let total = 0;
  for (const s of submissions) {
    const v = s.responses[field.id];
    if (v) { counts.set(v, (counts.get(v) ?? 0) + 1); total += 1; }
  }
  return (
    <div className="tally">
      <div className="tally-q">{field.label} <span className="muted small">({total} answered)</span></div>
      {field.choices.map((c) => {
        const n = counts.get(c.id) ?? 0;
        const pct = total ? Math.round((n / total) * 100) : 0;
        const correct = field.correct_choice === c.id;
        return (
          <div key={c.id} className={`tally-row${correct ? " correct" : ""}`}>
            <span className="tally-label">{c.text}{correct ? " ✓" : ""}</span>
            <div className="tally-bar-wrap"><div className="tally-bar" style={{ width: `${pct}%` }} /></div>
            <span className="tally-count">{n} ({pct}%)</span>
          </div>
        );
      })}
    </div>
  );
}

// Strip the instructor-only correct_choice so the preview matches what students
// see (mirrors the server's toClientField; kept local to avoid a server import).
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

export default function AdminLive() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"run" | "manage">("run");

  const [state, setState] = useState<AdminState | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const [launch, setLaunch] = useState<LaunchTarget | null>(null);
  const [launchMinutes, setLaunchMinutes] = useState<number>(5);
  const [launchLabel, setLaunchLabel] = useState<string>("");
  const [launchTitle, setLaunchTitle] = useState<string>("In-class response");
  const [now, setNow] = useState(Date.now());
  const [showJoin, setShowJoin] = useState(false);
  const [joinUrl, setJoinUrl] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const clockOffset = useRef(0);

  const loadState = useCallback(async () => {
    const res = await fetch("/api/admin/state", { cache: "no-store" });
    if (res.status === 401) { setAuthed(false); return; }
    setAuthed(true);
    const d: AdminState = await res.json();
    clockOffset.current = Date.parse(d.server_now) - Date.now();
    setState(d);
  }, []);

  const loadSessions = useCallback(async () => {
    const res = await fetch("/api/admin/sessions", { cache: "no-store" });
    if (res.ok) setSessions((await res.json()).sessions ?? []);
  }, []);

  const loadMonitor = useCallback(async (sessionId: string) => {
    const res = await fetch(`/api/admin/submissions?session=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
    if (res.ok) setMonitor(await res.json());
  }, []);

  // Initial auth check.
  useEffect(() => { void loadState(); }, [loadState]);

  // Poll state + sessions while authed on the Run tab.
  useEffect(() => {
    if (authed !== true) return;
    void loadState(); void loadSessions();
    const id = setInterval(() => { void loadState(); void loadSessions(); }, 5000);
    return () => clearInterval(id);
  }, [authed, loadState, loadSessions]);

  // Poll monitor while a session is live.
  useEffect(() => {
    const sid = state?.live?.session_id;
    if (authed !== true || !sid) { setMonitor(null); return; }
    void loadMonitor(sid);
    const id = setInterval(() => void loadMonitor(sid), 4000);
    return () => clearInterval(id);
  }, [authed, state?.live?.session_id, loadMonitor]);

  // Local clock for the countdown.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Generate the join QR (student URL) when the projector overlay opens.
  useEffect(() => {
    if (!showJoin) return;
    const url = `${window.location.origin}/`;
    setJoinUrl(url);
    let cancelled = false;
    void import("qrcode")
      .then((m) => m.default.toDataURL(url, { width: 480, margin: 1 }))
      .then((d) => { if (!cancelled) setQr(d); })
      .catch(() => { if (!cancelled) setQr(null); });
    return () => { cancelled = true; };
  }, [showJoin]);

  const login = async () => {
    setLoginErr(null);
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) { setLoginErr("Incorrect password"); return; }
    setPassword("");
    await loadState();
  };

  // Begin previewing a question (or a blank box) before opening it.
  const beginLaunch = (target: LaunchTarget) => {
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
    if (state?.live && !confirm("This closes the question that is currently open (and stops accepting new edits to it). Continue?")) return;
    const body =
      launch.mode === "question"
        ? { question_id: launch.question.id, minutes: launchMinutes, label: launchLabel.trim() }
        : { blank: true, minutes: launchMinutes, label: launchLabel.trim(), title: launchTitle.trim() };
    const res = await fetch("/api/admin/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) { alert("Could not open the question."); return; }
    setLaunch(null);
    await loadState(); await loadSessions();
  };

  const extend = async (minutes: number) => {
    await fetch("/api/admin/extend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ minutes }) });
    await loadState();
  };

  const closeNow = async () => {
    if (!confirm("Close the question now? Students can no longer submit.")) return;
    await fetch("/api/admin/close", { method: "POST" });
    await loadState(); await loadSessions();
  };

  const Brand = (
    <>
      <CourseNav current="inclass" />
      <div className="brandbar">
        <div className="inner">
          <span className="title">USC DSO 576 — Instructor Console</span>
          <span className="sub">In-Class Work</span>
        </div>
      </div>
    </>
  );

  if (authed === null) {
    return <>{Brand}<div className="container"><div className="card"><p className="muted">Loading…</p></div></div></>;
  }

  if (!authed) {
    return (
      <>
        {Brand}
        <div className="container">
          <div className="card" style={{ maxWidth: 420, margin: "40px auto" }}>
            <h1>Instructor login</h1>
            {loginErr && <p className="error">{loginErr}</p>}
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void login()} />
            <div style={{ marginTop: 14 }}><button type="button" onClick={() => void login()}>Log in</button></div>
          </div>
        </div>
      </>
    );
  }

  const live = state?.live ?? null;
  const remaining = live ? Date.parse(live.closes_at) - (now + clockOffset.current) : 0;
  const activeQuestions = (state?.questions ?? []).filter((q) => !q.archived);

  return (
    <>
      {Brand}
      {showJoin && (
        <div className="join-overlay">
          <button type="button" className="close-join small-btn" onClick={() => setShowJoin(false)}>✕ Close</button>
          <h1>Join the in-class activity</h1>
          <div className="join-url">{joinUrl.replace(/^https?:\/\//, "")}</div>
          {qr ? <img src={qr} alt="QR code linking to the student join page" /> : <p>Generating QR…</p>}
          <p>Open the link or scan the code on your phone.</p>
        </div>
      )}
      <div className="container wide">
        <div className="tabs">
          <button type="button" className={`tab${tab === "run" ? " active" : ""}`} onClick={() => setTab("run")}>Run</button>
          <button type="button" className={`tab${tab === "manage" ? " active" : ""}`} onClick={() => setTab("manage")}>Manage questions</button>
        </div>

        {tab === "manage" ? (
          <QuestionManager onChanged={() => void loadState()} />
        ) : (
          <>
            <div className="row" style={{ marginBottom: 14 }}>
              <button type="button" className="secondary small-btn" onClick={() => setShowJoin(true)}>📲 Project join screen (URL + QR)</button>
            </div>
            {/* Live banner */}
            {live ? (
              <div className="card" style={{ borderColor: "var(--good)" }}>
                <div className="spread">
                  <h2 style={{ margin: 0 }}>● Live: {live.title}</h2>
                  <span className={`timer${remaining <= 60000 ? " warning" : ""}`}>⏱ {remaining <= 0 ? "expired" : fmtRemaining(remaining)}</span>
                </div>
                {live.label && <p className="small muted" style={{ margin: "4px 0 0" }}>Run: <code>{live.label}</code></p>}
                <div className="row" style={{ marginTop: 12 }}>
                  <span className="muted small">Extend:</span>
                  <button type="button" className="gold small-btn" onClick={() => void extend(1)}>+1m</button>
                  <button type="button" className="gold small-btn" onClick={() => void extend(2)}>+2m</button>
                  <button type="button" className="gold small-btn" onClick={() => void extend(5)}>+5m</button>
                  <button type="button" className="secondary small-btn" onClick={() => void closeNow()}>Close now</button>
                </div>
                {monitor && (
                  <div style={{ marginTop: 14 }}>
                    <div className="spread">
                      <strong>
                        {monitor.submitted_count}{monitor.roster_size > 0 ? ` / ${monitor.roster_size}` : ""} submitted
                      </strong>
                      <a className="copy-btn" href={`/api/admin/export?session=${live.session_id}`} download>Export CSV</a>
                    </div>
                    {monitor.fields.some((f) => f.type === "mcq") && (
                      <div style={{ marginTop: 14 }}>
                        {monitor.fields.filter((f) => f.type === "mcq").map((f) => (
                          <McqTally key={f.id} field={f} submissions={monitor.submissions} />
                        ))}
                      </div>
                    )}
                    {monitor.roster_size > 0 && monitor.missing.length > 0 && (
                      <>
                        <p className="small muted" style={{ marginBottom: 4, marginTop: 10 }}>Not yet submitted:</p>
                        <div className="missing-chips">
                          {monitor.missing.map((n) => <span key={n} className="chip">{n}</span>)}
                        </div>
                      </>
                    )}
                    <div style={{ marginTop: 14 }}>
                      {monitor.submissions.length === 0 && <p className="muted small">No submissions yet.</p>}
                      {monitor.submissions.map((s, i) => (
                        <div className="monitor-sub" key={i}>
                          <div className="spread">
                            <span className="name">{s.student_name}{s.student_id ? ` (${s.student_id})` : s.cohort ? ` · ${s.cohort}` : ""}</span>
                            <span className="small muted">{s.submitted ? "submitted" : "draft"}</span>
                          </div>
                          {monitor.fields.map((f) => (
                            <div key={f.id} className="resp">
                              <span className="muted small">{f.label}: </span>
                              {s.responses[f.id] ?? <span className="muted">—</span>}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="card"><p className="muted">No question is open. Pick one below to start collecting responses.</p></div>
            )}

            {/* Open a question — preview & launch */}
            {launch ? (
              <div className="card" style={{ borderColor: "var(--gold)" }}>
                <div className="spread">
                  <h2 style={{ margin: 0 }}>
                    {launch.mode === "blank" ? "Open a blank response box" : `Preview: ${launch.question.title}`}
                  </h2>
                  <button type="button" className="copy-btn" onClick={() => setLaunch(null)}>← Back</button>
                </div>
                <p className="small muted" style={{ marginTop: 4 }}>This is exactly what students will see. Nothing opens until you click <strong>Open for the class</strong>.</p>

                {/* Student-facing preview */}
                <div className="launch-preview">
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
                      <p className="small muted" style={{ marginTop: 6 }}>You pose the question aloud; students type their answer in the box below.</p>
                      <div className="stack" style={{ marginTop: 10 }}>
                        <QuestionFieldView
                          field={{ id: "response", type: "text", label: "Your response", required: true, size: null, choices: null }}
                          value=""
                          onChange={() => {}}
                          disabled
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      {launch.question.prompt.trim() && (
                        <div className="qcontent"><PromptView text={launch.question.prompt} /></div>
                      )}
                      {launch.question.inputs && <InputsBox md={launch.question.inputs} />}
                      <div className="stack">
                        {launch.question.fields.map((f) => (
                          <QuestionFieldView key={f.id} field={toPreviewField(f)} value="" onChange={() => {}} disabled />
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Launch controls */}
                <div className="field-block" style={{ marginTop: 18 }}>
                  <label htmlFor="run-label">Run name (for your CSV &amp; records)</label>
                  <input
                    id="run-label"
                    type="text"
                    value={launchLabel}
                    onChange={(e) => setLaunchLabel(e.target.value)}
                    placeholder="06-25-end-of-class-reflection"
                  />
                  <p className="small muted" style={{ marginTop: 6 }}>Pre-filled from today&apos;s date — edit it so each run is distinct (the same question can be used in different classes).</p>
                </div>

                <label style={{ marginBottom: 6 }}>Time limit</label>
                <div className="row minute-btns">
                  {PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={launchMinutes === p ? "" : "secondary small-btn"}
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

                <div className="row" style={{ marginTop: 18 }}>
                  <button
                    type="button"
                    onClick={() => void confirmOpen()}
                    disabled={!Number.isFinite(launchMinutes) || launchMinutes < 1 || launchMinutes > 180}
                  >
                    Open for the class ({Number.isFinite(launchMinutes) ? launchMinutes : "?"}m)
                  </button>
                  <button type="button" className="secondary" onClick={() => setLaunch(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="card">
                <h2>Open a question</h2>
                <div className="qlist-item" style={{ background: "var(--gold-soft)", borderColor: "var(--gold)" }}>
                  <div>
                    <strong>Blank response box</strong>
                    <span className="pill">ad-hoc</span>
                    <div className="small muted" style={{ marginTop: 2 }}>Pose a question aloud; students answer in one open box.</div>
                  </div>
                  <button type="button" onClick={() => beginLaunch({ mode: "blank" })}>Set up →</button>
                </div>
                {activeQuestions.length === 0 && <p className="muted">No saved questions yet — add one in the Manage tab, or use the blank box above.</p>}
                {activeQuestions.map((q) => (
                  <div className="qlist-item" key={q.id}>
                    <div>
                      <strong>{q.title}</strong>
                      {q.fields.some((f) => f.type === "mcq") && <span className="pill mcq">MCQ</span>}
                      <span className="pill">{q.fields.length} field{q.fields.length > 1 ? "s" : ""}</span>
                      <span className="pill">{q.default_minutes}m</span>
                    </div>
                    <button type="button" onClick={() => beginLaunch({ mode: "question", question: q })}>Preview &amp; open →</button>
                  </div>
                ))}
              </div>
            )}

            {/* Past sessions / export */}
            <div className="card">
              <h2>Sessions &amp; export</h2>
              {sessions.length === 0 && <p className="muted">No sessions yet.</p>}
              {sessions.length > 0 && (
                <table className="data">
                  <thead><tr><th>Opened</th><th>Run name</th><th>Question</th><th>Responses</th><th></th></tr></thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td>{new Date(s.opened_at).toLocaleString()}{s.live && <span className="pill live">live</span>}</td>
                        <td>{s.label ? <code>{s.label}</code> : <span className="muted">—</span>}</td>
                        <td>{s.title}</td>
                        <td>{s.submission_count}</td>
                        <td><a className="copy-btn" href={`/api/admin/export?session=${s.id}`} download>CSV</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
