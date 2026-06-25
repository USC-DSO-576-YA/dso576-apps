"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PromptView from "./PromptView";
import InputsBox from "./InputsBox";
import QuestionField from "./QuestionField";
import IdentityField, { type Identity } from "./IdentityField";
import SaveIndicator, { type SaveStatus, type SaveErrorKind } from "./SaveIndicator";
import CourseNav from "./CourseNav";
import type { ClientField } from "@/lib/types";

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

const POLL_MS = 4000;
const NAME_KEY = "icw_student_name"; // legacy (name-only) — migrated on load
const IDENTITY_KEY = "icw_student_identity";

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
  const [live, setLive] = useState<LiveQuestion | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<number | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<SaveErrorKind>("network");
  const [finalized, setFinalized] = useState(false);
  const [expired, setExpired] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [toast, setToast] = useState<Notice | null>(null);

  const clockOffset = useRef(0); // serverNow - clientNow (ms)
  const answersRef = useRef(answers);
  const identityRef = useRef(identity);
  const sessionRef = useRef<string | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expiredHandled = useRef(false);

  answersRef.current = answers;
  identityRef.current = identity;

  const notify = useCallback((msg: string) => setToast({ msg, kind: "notice" }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Remembered identity (migrating a legacy name-only value if present).
  useEffect(() => {
    try {
      const saved = localStorage.getItem(IDENTITY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Identity>;
        if (parsed && typeof parsed.name === "string" && parsed.name.trim()) {
          setIdentity({
            name: parsed.name,
            email: typeof parsed.email === "string" ? parsed.email : null,
            cohort: typeof parsed.cohort === "string" ? parsed.cohort : null,
            source: parsed.source === "roster" ? "roster" : "self",
          });
          return;
        }
      }
      const legacy = localStorage.getItem(NAME_KEY);
      if (legacy && legacy.trim()) setIdentity({ name: legacy, email: null, cohort: null, source: "self" });
    } catch { /* ignore */ }
  }, []);

  const setRememberedIdentity = (id: Identity) => {
    setIdentity(id);
    identityRef.current = id;
    try { localStorage.setItem(IDENTITY_KEY, JSON.stringify(id)); } catch { /* ignore */ }
  };
  const clearIdentity = () => {
    setIdentity(null);
    identityRef.current = null;
    try { localStorage.removeItem(IDENTITY_KEY); localStorage.removeItem(NAME_KEY); } catch { /* ignore */ }
  };

  // Roster (once).
  useEffect(() => {
    fetch("/api/roster", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setNames(Array.isArray(d.names) ? d.names : []))
      .catch(() => setNames([]));
  }, []);

  // Save the full current answer set. finalize=true stamps submitted_at.
  const save = useCallback(
    async (
      finalize: boolean,
      beacon = false
    ): Promise<{ ok: boolean; error?: string; mode?: SaveErrorKind }> => {
      const id = identityRef.current;
      const n = id?.name.trim();
      const sid = sessionRef.current;
      if (!n || !sid) return { ok: false, error: "no_identity" }; // need identity + live session
      const body = JSON.stringify({
        name: n,
        email: id?.email ?? undefined,
        cohort: id?.cohort ?? undefined,
        responses: answersRef.current,
        finalize,
      });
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
          // We DID reach the server — this is a server-side failure, not the
          // student's connection. Classify so the message is accurate.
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
        // fetch threw / no response — a genuine connectivity problem.
        setSaveError("network");
        setSaveStatus("error");
        return { ok: false, error: "network", mode: "network" };
      }
    },
    []
  );

  // Explicit Submit: validate required fields client-side first (clear message),
  // then finalize and surface any server error reason instead of a silent fail.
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
        : r.error === "no_identity" ? "Pick or add your name first."
        : r.mode === "network" ? "Couldn't submit — please check your connection and try again."
        : "Something went wrong saving your response. Try again — if it keeps happening, let your instructor know.";
      setToast({ kind: "error", msg });
    }
  }, [live?.fields, save]);

  const onAnswer = (fieldId: string, value: string) => {
    const field = live?.fields.find((f) => f.id === fieldId);
    setAnswers((prev) => ({ ...prev, [fieldId]: value }));
    answersRef.current = { ...answersRef.current, [fieldId]: value };
    if (!identityRef.current?.name.trim()) {
      setSaveStatus("idle");
      return;
    }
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

  // Poll /api/live.
  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/live", { cache: "no-store" });
      const d = await res.json();
      setLastChecked(Date.now());
      if (d.server_now) clockOffset.current = Date.parse(d.server_now) - Date.now();
      if (d.live) {
        const q = d as LiveQuestion;
        if (sessionRef.current !== q.session_id) {
          // New question opened: reset answer state, then repopulate if we can.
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
    } catch { /* keep last state; lastChecked not updated => visible staleness */ }
    finally { setLoading(false); }
  }, []);

  // Pull any existing submission for this session + current name into the form.
  const repopulate = useCallback(async (sessionId: string) => {
    const n = identityRef.current?.name.trim();
    if (!n) return;
    try {
      const res = await fetch(
        `/api/my-submission?session=${encodeURIComponent(sessionId)}&name=${encodeURIComponent(n)}`,
        { cache: "no-store" }
      );
      const d = await res.json();
      if (d.found && d.responses) {
        setAnswers(d.responses);
        answersRef.current = d.responses;
        if (d.submitted) setFinalized(true);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    void poll();
    const id = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(id);
  }, [poll]);

  // When the identity is set while a question is already live, repopulate once.
  useEffect(() => {
    if (live && identity?.name.trim()) void repopulate(live.session_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity?.name, live?.session_id]);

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
          if (inTextarea()) return; // allow copying/cutting one's own answer OUT
          e.preventDefault(); notify(k === "c" ? BLOCK.copy : BLOCK.cut);
        } else if (k === "v") {
          e.preventDefault(); notify(BLOCK.paste); // paste blocked everywhere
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

  if (loading) {
    return (
      <>
        {Brand}
        <div className="container"><div className="card waiting"><p className="muted">Loading…</p></div></div>
      </>
    );
  }

  // Closed / waiting screen.
  if (!live) {
    return (
      <>
        {Brand}
        <div className="container">
          <div className="card waiting">
            <h1>No question is open right now</h1>
            <p className="muted">
              This page collects in-class responses for <strong>USC DSO&nbsp;576</strong>. When your
              instructor opens a question, it will appear here automatically.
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
  const nameMissing = !identity?.name.trim();

  return (
    <>
      {Brand}
      <div className="container">
        <div className="card">
          <div className="spread" style={{ marginBottom: 12 }}>
            <h1 style={{ margin: 0 }}>{live.title}</h1>
            <span className={`timer${warn ? " warning" : ""}`} aria-hidden="true">
              ⏱ {expired ? "Time's up" : fmtRemaining(remainingMs ?? 0)}
            </span>
          </div>
          {/* Quiet SR announcements: only at the 1-min warning and at expiry. */}
          <span className="sr-only" aria-live="polite">
            {expired ? "Time's up. Your response was submitted." : warn ? "One minute remaining." : ""}
          </span>

          {/* Anti-copy question region */}
          <div className="qcontent" {...blockHandlers(notify)}>
            <PromptView text={live.prompt} />
          </div>
          {live.inputs && <InputsBox md={live.inputs} />}

          <IdentityField
            names={names}
            identity={identity}
            onSet={setRememberedIdentity}
            onClear={clearIdentity}
            disabled={expired}
          />
          {nameMissing && <p className="small" style={{ marginTop: -8, color: "var(--bad)" }}>Pick or add your name above to start answering.</p>}

          <div className="stack" style={{ marginTop: 8 }}>
            {live.fields.map((f) => (
              <QuestionField
                key={f.id}
                field={f}
                value={answers[f.id] ?? ""}
                onChange={onAnswer}
                disabled={expired || nameMissing}
              />
            ))}
          </div>

          <div className="spread" style={{ marginTop: 8 }}>
            <SaveIndicator status={saveStatus} errorKind={saveError} onRetry={() => void save(false)} />
            {!expired ? (
              <button type="button" onClick={() => void onSubmit()} disabled={nameMissing}>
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
