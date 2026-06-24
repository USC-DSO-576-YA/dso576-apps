"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QuestionManager from "./QuestionManager";
import CourseNav from "./CourseNav";
import type { QuestionRow } from "@/lib/types";

interface LiveInfo {
  session_id: string;
  title: string;
  slug: string | null;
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
  opened_at: string;
  closed_at: string | null;
  live: boolean;
  submission_count: number;
}
interface Monitor {
  fields: { id: string; label: string; type: string }[];
  submissions: { student_name: string; student_id: string | null; responses: Record<string, string>; submitted: boolean; updated_at: string }[];
  submitted_count: number;
  roster_size: number;
  missing: string[];
}

const PRESETS = [5, 10, 15, 30];

function fmtRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

export default function AdminLive() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"run" | "manage">("run");

  const [state, setState] = useState<AdminState | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const [customMin, setCustomMin] = useState<number>(5);
  const [now, setNow] = useState(Date.now());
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

  const open = async (questionId: string, minutes: number) => {
    if (state?.live && !confirm("This closes the question that is currently open (and stops accepting new edits to it). Continue?")) return;
    const res = await fetch("/api/admin/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: questionId, minutes }),
    });
    if (!res.ok) { alert("Could not open the question."); }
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
      <div className="container wide">
        <div className="tabs">
          <button type="button" className={`tab${tab === "run" ? " active" : ""}`} onClick={() => setTab("run")}>Run</button>
          <button type="button" className={`tab${tab === "manage" ? " active" : ""}`} onClick={() => setTab("manage")}>Manage questions</button>
        </div>

        {tab === "manage" ? (
          <QuestionManager onChanged={() => void loadState()} />
        ) : (
          <>
            {/* Live banner */}
            {live ? (
              <div className="card" style={{ borderColor: "var(--good)" }}>
                <div className="spread">
                  <h2 style={{ margin: 0 }}>● Live: {live.title}</h2>
                  <span className={`timer${remaining <= 60000 ? " warning" : ""}`}>⏱ {remaining <= 0 ? "expired" : fmtRemaining(remaining)}</span>
                </div>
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
                            <span className="name">{s.student_name}{s.student_id ? ` (${s.student_id})` : ""}</span>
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

            {/* Open a question */}
            <div className="card">
              <h2>Open a question</h2>
              {activeQuestions.length === 0 && <p className="muted">No questions yet — add one in the Manage tab.</p>}
              {activeQuestions.map((q) => (
                <div className="qlist-item" key={q.id}>
                  <div>
                    <strong>{q.title}</strong>
                    {q.fields.some((f) => f.type === "mcq") && <span className="pill mcq">MCQ</span>}
                    <span className="pill">{q.fields.length} field{q.fields.length > 1 ? "s" : ""}</span>
                  </div>
                  <div className="row minute-btns">
                    <button type="button" onClick={() => void open(q.id, q.default_minutes)}>Open ({q.default_minutes}m)</button>
                    {PRESETS.filter((p) => p !== q.default_minutes).map((p) => (
                      <button key={p} type="button" className="secondary small-btn" onClick={() => void open(q.id, p)}>{p}m</button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="row" style={{ marginTop: 10 }}>
                <span className="muted small">Custom minutes:</span>
                <input type="number" min={1} max={180} value={customMin} onChange={(e) => setCustomMin(Number(e.target.value))} style={{ width: 90 }} />
                <span className="small muted">— then click a question&apos;s “Open”. (Custom applies via the presets above; use Extend for more.)</span>
              </div>
            </div>

            {/* Past sessions / export */}
            <div className="card">
              <h2>Sessions &amp; export</h2>
              {sessions.length === 0 && <p className="muted">No sessions yet.</p>}
              {sessions.length > 0 && (
                <table className="data">
                  <thead><tr><th>Opened</th><th>Question</th><th>Responses</th><th></th></tr></thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td>{new Date(s.opened_at).toLocaleString()}{s.live && <span className="pill live">live</span>}</td>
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
