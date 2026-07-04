"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PromptView from "./PromptView";
import InputsBox from "./InputsBox";
import QuestionField from "./QuestionField";
import SaveIndicator, { type SaveStatus, type SaveErrorKind } from "./SaveIndicator";
import CourseNav from "./CourseNav";
import type { ClientField } from "@/lib/types";
import { trySilentSSO, stripSsoNoneParam, clearSsoTried } from "@/lib/sso";
import { maskCode } from "@/lib/maskCode";

interface LiveQuestion {
  session_id: string;
  title: string;
  prompt: string;
  inputs: string | null;
  fields: ClientField[];
  closes_at: string;
  server_now: string;
}

type Notice = { msg: string; kind: "error" | "notice" };
type AuthState = "loading" | "anon" | "authed";

const POLL_MS = 4000;
const CODE_KEY = "icw_code"; // cached access code (like the quiz app's pq_code)

const BLOCK = {
  copy: "Copying the question is disabled — read it and type your own response.",
  cut: "Cutting is disabled here.",
  contextmenu: "Right-click is disabled on the question.",
  drag: "Dragging text is disabled.",
  paste: "Pasting is disabled — type your own honest response in your own words.",
  devtools: "Developer tools are discouraged here.",
};

function blockHandlers(notify: (m: string) => void) {
  return {
    onContextMenu: (e: React.SyntheticEvent) => { e.preventDefault(); notify(BLOCK.contextmenu); },
    onCopy: (e: React.SyntheticEvent) => { e.preventDefault(); notify(BLOCK.copy); },
    onCut: (e: React.SyntheticEvent) => { e.preventDefault(); notify(BLOCK.cut); },
    onDragStart: (e: React.SyntheticEvent) => { e.preventDefault(); notify(BLOCK.drag); },
  };
}

function fmtRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export default function StudentLive() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [sectionLabel, setSectionLabel] = useState<string | null>(null);
  const [code, setCode] = useState(""); // cached access code, shown once signed in
  const [codeRevealed, setCodeRevealed] = useState(false); // masked by default (anti shoulder-surf)
  const [entryCode, setEntryCode] = useState("");
  const [entryError, setEntryError] = useState<string | null>(null);
  const [entryBusy, setEntryBusy] = useState(false);

  const [live, setLive] = useState<LiveQuestion | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<SaveErrorKind>("network");
  const [finalized, setFinalized] = useState(false);
  const [expired, setExpired] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [toast, setToast] = useState<Notice | null>(null);

  const clockOffset = useRef(0); // serverNow - clientNow (ms)
  const answersRef = useRef(answers);
  const authRef = useRef<AuthState>("loading");
  const sessionRef = useRef<string | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expiredHandled = useRef(false);

  answersRef.current = answers;
  authRef.current = auth;

  // Surface the student's FULL access code once signed in (read from the same
  // cache doLogin writes). Their own credential, already client-side — never logged/sent.
  useEffect(() => {
    if (auth !== "authed") { setCode(""); return; }
    try { setCode(localStorage.getItem(CODE_KEY)?.trim() ?? ""); } catch { /* ignore */ }
  }, [auth]);

  const notify = useCallback((msg: string) => setToast({ msg, kind: "notice" }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Attempt code login (direct entry or auto-login from a cached code).
  const doLogin = useCallback(async (code: string): Promise<boolean> => {
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) return false;
      try { localStorage.setItem(CODE_KEY, code.trim()); } catch { /* ignore */ }
      clearSsoTried(); // login succeeded: let a later logout+reopen re-check the other app
      setAuth("authed");
      authRef.current = "authed";
      return true;
    } catch {
      return false;
    }
  }, []);

  // On mount: check session state; if anon, try a cached code, then a ONE-TIME
  // silent cross-app SSO bounce (§A) before finally showing the code gate.
  useEffect(() => {
    let cancelled = false;
    stripSsoNoneParam(); // clean a `?sso=none` marker left by a no-session bounce
    (async () => {
      try {
        const res = await fetch("/api/me", { cache: "no-store" });
        const d = await res.json();
        if (cancelled) return;
        if (d.authed && d.section_id) {
          setAuth("authed");
          setSectionLabel(d.section_label ?? null);
          return;
        }
      } catch { /* fall through to cached code */ }
      let cached: string | null = null;
      try { cached = localStorage.getItem(CODE_KEY); } catch { /* ignore */ }
      if (cached && cached.trim()) {
        const ok = await doLogin(cached);
        if (!cancelled && ok) return;
      }
      if (cancelled) return;
      // Still unauthenticated → one silent cross-app SSO round-trip. trySilentSSO
      // sets the `dso_sso_tried` guard BEFORE navigating, so a return with
      // ?sso=none can't re-trigger it. Leave auth in "loading" (no setAuth) so the
      // Loading screen shows during the redirect instead of the code gate.
      if (trySilentSSO("inclass")) return;
      setAuth("anon");
    })();
    return () => { cancelled = true; };
  }, [doLogin]);

  const onEnterCode = useCallback(async () => {
    const code = entryCode.trim();
    if (!code) { setEntryError("Enter your access code."); return; }
    setEntryBusy(true);
    setEntryError(null);
    const ok = await doLogin(code);
    setEntryBusy(false);
    if (!ok) { setEntryError("That code isn't valid. Check it and try again."); return; }
    setEntryCode("");
  }, [entryCode, doLogin]);

  const logout = useCallback(async () => {
    try { await fetch("/api/login", { method: "DELETE" }); } catch { /* ignore */ }
    try { localStorage.removeItem(CODE_KEY); } catch { /* ignore */ }
    sessionRef.current = null;
    setLive(null);
    setSectionLabel(null);
    setAuth("anon");
    authRef.current = "anon";
  }, []);

  // Save the full current answer set. finalize=true stamps submitted_at.
  const save = useCallback(
    async (finalize: boolean, beacon = false): Promise<{ ok: boolean; error?: string; mode?: SaveErrorKind }> => {
      const sid = sessionRef.current;
      if (authRef.current !== "authed" || !sid) return { ok: false, error: "no_session" };
      const body = JSON.stringify({ responses: answersRef.current, finalize });
      if (beacon && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon("/api/submit", new Blob([body], { type: "application/json" }));
        return { ok: true };
      }
      setSaveStatus("saving");
      try {
        const res = await fetch("/api/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        });
        if (!res.ok) {
          const d = (await res.json().catch(() => ({}))) as { error?: string };
          const mode: SaveErrorKind =
            res.status === 409 || d.error === "closed" ? "closed" : "server";
          setSaveError(mode);
          setSaveStatus("error");
          return { ok: false, error: d.error, mode };
        }
        setSaveStatus("saved");
        if (finalize) setFinalized(true);
        return { ok: true };
      } catch {
        setSaveError("network");
        setSaveStatus("error");
        return { ok: false, error: "network", mode: "network" };
      }
    },
    []
  );

  // Explicit Submit: validate required fields client-side first, then finalize.
  const onSubmit = useCallback(async () => {
    const fields = live?.fields ?? [];
    const missing = fields.filter((f) => f.required && !(answersRef.current[f.id] ?? "").trim());
    if (missing.length > 0) {
      setToast({ kind: "error", msg: `Please answer: ${missing.map((f) => f.label).join(", ")}.` });
      return;
    }
    const r = await save(true);
    if (!r.ok) {
      const msg =
        r.error === "incomplete" ? "Please fill in all required fields before submitting."
        : r.error === "closed" || r.mode === "closed" ? "This question just closed."
        : r.error === "no_session" ? "Enter your access code first."
        : r.mode === "network" ? "Couldn't submit — please check your connection and try again."
        : "Something went wrong saving your response. Try again — if it keeps happening, let your instructor know.";
      setToast({ kind: "error", msg });
    }
  }, [live?.fields, save]);

  const onAnswer = (fieldId: string, value: string) => {
    const field = live?.fields.find((f) => f.id === fieldId);
    setAnswers((prev) => ({ ...prev, [fieldId]: value }));
    answersRef.current = { ...answersRef.current, [fieldId]: value };
    if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
    if (field?.type === "mcq") {
      void save(false); // discrete: save immediately
    } else {
      setSaveStatus("saving");
      debounceTimer.current = setTimeout(() => { debounceTimer.current = null; void save(false); }, 800);
    }
  };

  // Flush pending debounce on page hide (best-effort).
  useEffect(() => {
    const onHide = () => {
      if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
      void save(false, true);
    };
    const onVis = () => { if (document.visibilityState === "hidden") onHide(); };
    window.addEventListener("beforeunload", onHide);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("beforeunload", onHide);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [save]);

  // Pull any existing submission for this session into the form.
  const repopulate = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`/api/my-submission?session=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const d = await res.json();
      if (d.found && d.responses) {
        setAnswers(d.responses);
        answersRef.current = d.responses;
        if (d.submitted) setFinalized(true);
      }
    } catch { /* ignore */ }
  }, []);

  // Poll /api/live (only while authed).
  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/live", { cache: "no-store" });
      const d = await res.json();
      setLastChecked(Date.now());
      if (d.server_now) clockOffset.current = Date.parse(d.server_now) - Date.now();
      if (d.authed === false) { setAuth("anon"); authRef.current = "anon"; setLive(null); sessionRef.current = null; return; }
      if (d.live) {
        const q = d as LiveQuestion;
        if (sessionRef.current !== q.session_id) {
          sessionRef.current = q.session_id;
          setAnswers({});
          answersRef.current = {};
          setFinalized(false);
          setExpired(false);
          expiredHandled.current = false;
          setSaveStatus("idle");
          void repopulate(q.session_id);
        }
        setLive(q);
      } else {
        sessionRef.current = null;
        setLive(null);
      }
    } catch { /* keep last state */ }
    finally { setLoading(false); }
  }, [repopulate]);

  useEffect(() => {
    if (auth !== "authed") return;
    void poll();
    const id = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(id);
  }, [auth, poll]);

  // Countdown tick.
  useEffect(() => {
    if (!live) { setRemainingMs(null); return; }
    const tick = () => {
      const serverNow = Date.now() + clockOffset.current;
      const rem = Date.parse(live.closes_at) - serverNow;
      setRemainingMs(rem);
      if (rem <= 0 && !expiredHandled.current) {
        expiredHandled.current = true;
        setExpired(true);
        if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
        void save(false); // flush latest draft within the server grace window
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [live, save]);

  // Anti-copy keyboard deterrents.
  useEffect(() => {
    const inTextarea = () => {
      const el = document.activeElement as HTMLElement | null;
      return !!el && el.tagName === "TEXTAREA";
    };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "F12" || (mod && e.shiftKey && ["i", "j", "c"].includes(k))) {
        e.preventDefault(); notify(BLOCK.devtools); return;
      }
      if (mod && !e.shiftKey && !e.altKey) {
        if (k === "c" || k === "x") {
          if (inTextarea()) return;
          e.preventDefault(); notify(k === "c" ? BLOCK.copy : BLOCK.cut);
        } else if (k === "v") {
          e.preventDefault(); notify(BLOCK.paste);
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [notify]);

  const Brand = (
    <>
      <CourseNav current="inclass" />
      <div className="brandbar">
        <div className="inner">
          <span className="title">USC DSO 576 — In-Class Work</span>
          <span className="sub">Live response collection</span>
        </div>
      </div>
    </>
  );

  if (auth === "loading") {
    return (
      <>
        {Brand}
        <div className="container"><div className="card waiting"><p className="muted">Loading…</p></div></div>
      </>
    );
  }

  // Code gate — not signed in.
  if (auth === "anon") {
    return (
      <>
        {Brand}
        <div className="container">
          <div className="card" style={{ maxWidth: 460, margin: "40px auto" }}>
            <h1>Enter your access code</h1>
            <p className="muted small">
              Use the same access code you use for the practice quiz. It signs you in so your
              in-class responses are credited to you — no name typing needed.
            </p>
            {entryError && <p className="error">{entryError}</p>}
            <div className="field-block" style={{ marginTop: 10 }}>
              <label htmlFor="code">Access code</label>
              <input
                id="code"
                type="text"
                value={entryCode}
                autoComplete="off"
                disabled={entryBusy}
                onChange={(e) => setEntryCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void onEnterCode()}
                placeholder="e.g. ABCD"
              />
            </div>
            <button type="button" onClick={() => void onEnterCode()} disabled={entryBusy}>
              {entryBusy ? "Checking…" : "Continue"}
            </button>
          </div>
        </div>
      </>
    );
  }

  const SignedIn = (
    <div className="identity-confirmed">
      <div>
        <div className="who">Signed in{sectionLabel ? ` · ${sectionLabel}` : ""}</div>
        {code && (
          // Partly visible by default (first char + last two, via maskCode —
          // identical treatment + label to the quiz + setup apps) so the student
          // can recognise their own code and confirm they're signed in correctly,
          // with an inline reveal for the rest. Reveal is local UI only.
          <div className="small muted">
            Code: <code>{codeRevealed ? code : maskCode(code)}</code>
            <button
              type="button"
              onClick={() => setCodeRevealed((r) => !r)}
              aria-pressed={codeRevealed}
              aria-label={codeRevealed ? "Hide access code" : "Show access code"}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                marginLeft: 6,
                color: "inherit",
                font: "inherit",
                textDecoration: "underline",
                cursor: "pointer",
              }}
            >
              {codeRevealed ? "hide" : "show"}
            </button>
          </div>
        )}
        <div className="small muted">Your responses are credited via your access code.</div>
      </div>
      <button type="button" className="secondary small-btn" onClick={() => void logout()}>Sign out</button>
    </div>
  );

  // Closed / waiting screen (authed but no live question).
  if (loading || !live) {
    return (
      <>
        {Brand}
        <div className="container">
          <div className="card waiting">
            {SignedIn}
            <h1>{loading ? "Loading…" : "No question is open right now"}</h1>
            <p className="muted">
              This page collects in-class responses for <strong>USC DSO&nbsp;576</strong>. When your
              instructor opens a question for your section, it will appear here automatically.
            </p>
            <p className="small muted" style={{ marginTop: 18 }}>
              <span className="dot" aria-hidden="true" />
              {lastChecked ? `Live — last checked ${new Date(lastChecked).toLocaleTimeString()}` : "Connecting…"}
            </p>
          </div>
        </div>
      </>
    );
  }

  const warn = remainingMs != null && remainingMs <= 60_000;

  return (
    <>
      {Brand}
      <div className="container">
        <div className="card">
          {SignedIn}
          <div className="spread" style={{ marginBottom: 12 }}>
            <h1 style={{ margin: 0 }}>{live.title}</h1>
            <span className={`timer${warn ? " warning" : ""}`} aria-hidden="true">
              ⏱ {expired ? "Time's up" : fmtRemaining(remainingMs ?? 0)}
            </span>
          </div>
          <span className="sr-only" aria-live="polite">
            {expired ? "Time's up. Your response was submitted." : warn ? "One minute remaining." : ""}
          </span>

          <div className="qcontent" {...blockHandlers(notify)}>
            <PromptView text={live.prompt} />
          </div>
          {live.inputs && <InputsBox md={live.inputs} />}

          <div className="stack" style={{ marginTop: 8 }}>
            {live.fields.map((f) => (
              <QuestionField
                key={f.id}
                field={f}
                value={answers[f.id] ?? ""}
                onChange={onAnswer}
                disabled={expired}
              />
            ))}
          </div>

          <div className="spread" style={{ marginTop: 8 }}>
            <SaveIndicator status={saveStatus} errorKind={saveError} onRetry={() => void save(false)} />
            {!expired ? (
              <button type="button" onClick={() => void onSubmit()}>
                {finalized ? "Update my response" : "Submit"}
              </button>
            ) : (
              <span className="good">Time's up — your response was submitted.</span>
            )}
          </div>

          {finalized && !expired && (
            <p className="small good" style={{ marginTop: 8 }}>
              Submitted ✓ — you can keep editing and it saves automatically until time runs out.
            </p>
          )}
          {expired && (
            <p className="small muted" style={{ marginTop: 8 }}>
              The question is closed. Your last saved answer is what was recorded.
            </p>
          )}
        </div>
      </div>

      {toast && <div className={`toast ${toast.kind}`} role="status">{toast.msg}</div>}
    </>
  );
}
