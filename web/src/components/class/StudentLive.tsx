"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PromptView from "@/components/shared/PromptView";
import InputsBox from "@/components/shared/InputsBox";
import SignInCard from "@/components/shared/SignInCard";
import FreeTextNotice from "@/components/shared/FreeTextNotice";
import { useAccountAuth } from "@/components/shared/useAccountAuth";
import QuestionField from "@/components/shared/QuestionField";
import SaveIndicator, { type SaveStatus, type SaveErrorKind } from "@/components/shared/SaveIndicator";
import {
  blockSurfaceHandlers,
  useAntiCopy,
  type AntiCopyMessages,
  type AntiCopyRules,
} from "@/components/shared/useAntiCopy";
import { fmtRemaining, useLiveCountdown, useServerClock } from "@/components/shared/useServerClock";
import type { ClientField } from "@/lib/class/types";

// The live in-class question client (ported from in_class_work_app
// StudentLive.tsx). The old anonymous gate + cached-code login + silent SSO
// machinery is GONE (plan §3): signed out renders the shared inline SignInCard
// (the URL never changes); signed in, the dso_session cookie identifies the
// student and their section's live question loads. The app-level brand bar died
// too — that's the shared TopBar's job now. Autosave / finalize / countdown /
// anti-copy behavior is identical to the old app.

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

const BLOCK = {
  copy: "Copying the question is disabled — read it and type your own response.",
  cut: "Cutting is disabled here.",
  contextmenu: "Right-click is disabled on the question.",
  drag: "Dragging text is disabled.",
  paste: "Pasting is disabled — type your own honest response in your own words.",
  pasteCode:
    "Pasting is disabled — type your own Python draft; you can copy your own work out afterward.",
  devtools: "Developer tools are discouraged here.",
} satisfies AntiCopyMessages;

// Class keyboard rules: paste is blocked only INSIDE the answer boxes (so
// students type their own responses) and allowed everywhere else; the provided
// .inputs-box IS copyable (same as the quiz — students run the inputs locally);
// nothing is blocked while signed out (never fight the sign-in form).
const CLASS_ANTI_COPY_RULES: AntiCopyRules = {
  allowCopyCutInInputsBox: true,
  blockPaste: "textarea-only",
};

export default function StudentLive() {
  // On mount (and again after SignInCard succeeds): the session cookie is the
  // ONLY session state. /api/auth/me → authed + section label, or the sign-in
  // gate; a transient failure shows the gate rather than spinning forever
  // (signing in or a reload recovers). No cached codes, no SSO bounce.
  const authQ = useAccountAuth();
  const authed = !authQ.loading && authQ.identity !== null;
  const sectionLabel = authQ.sectionLabel;

  const [live, setLive] = useState<LiveQuestion | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<SaveErrorKind>("network");
  const [finalized, setFinalized] = useState(false);
  const [expired, setExpired] = useState(false);
  const [toast, setToast] = useState<Notice | null>(null);

  const clock = useServerClock(); // synced imperatively from the poll below
  const remainingMs = useLiveCountdown(clock, live?.closes_at ?? null);
  const answersRef = useRef(answers);
  const authedRef = useRef(false);
  const sessionRef = useRef<string | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expiredHandled = useRef(false);

  answersRef.current = answers;
  authedRef.current = authed;

  const notify = useCallback((msg: string) => setToast({ msg, kind: "notice" }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Save the full current answer set. finalize=true stamps submitted_at.
  const save = useCallback(
    async (finalize: boolean, beacon = false): Promise<{ ok: boolean; error?: string; mode?: SaveErrorKind }> => {
      const sid = sessionRef.current;
      if (!authedRef.current || !sid) return { ok: false, error: "no_session" };
      const body = JSON.stringify({ responses: answersRef.current, finalize });
      if (beacon && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon("/api/class/submit", new Blob([body], { type: "application/json" }));
        return { ok: true };
      }
      setSaveStatus("saving");
      try {
        const res = await fetch("/api/class/submit", {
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
        : r.error === "no_session" ? "Sign in first."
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
      const res = await fetch(`/api/class/my-submission?session=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const d = await res.json();
      if (d.found && d.responses) {
        setAnswers(d.responses);
        answersRef.current = d.responses;
        if (d.submitted) setFinalized(true);
      }
    } catch { /* ignore */ }
  }, []);

  // Poll /api/class/live (only while authed). This stateful realtime loop
  // stays hand-rolled (session-change side effects, clock offset, keep-last-
  // state on blips) — useApiGet owns plain load paths, not this. A 401
  // (revoked/expired session) re-checks /api/auth/me, which drops back to the
  // sign-in gate.
  const { retry: recheckAuth } = authQ;
  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/class/live", { cache: "no-store" });
      if (res.status === 401) {
        setLive(null);
        sessionRef.current = null;
        void recheckAuth();
        return;
      }
      const d = await res.json();
      setLastChecked(Date.now());
      clock.sync(d.server_now);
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
  }, [repopulate, recheckAuth, clock]);

  useEffect(() => {
    if (!authed) return;
    void poll();
    const id = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(id);
  }, [authed, poll]);

  // Countdown expiry: the 1s tick lives in useLiveCountdown; this effect fires
  // ONCE when it crosses zero — flush the latest draft within the server grace
  // window. expiredHandled resets when the poll sees a new session.
  useEffect(() => {
    if (remainingMs === null || remainingMs > 0 || expiredHandled.current) return;
    expiredHandled.current = true;
    setExpired(true);
    if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
    void save(false); // flush latest draft within the server grace window
  }, [remainingMs, save]);

  // Anti-copy keyboard deterrents (shared hook; class rules above).
  useAntiCopy({ enabled: authed, messages: BLOCK, rules: CLASS_ANTI_COPY_RULES, notify });

  if (authQ.loading) {
    return (
      <div className="card waiting"><p className="muted">Loading…</p></div>
    );
  }

  // Signed out (or the auth check failed): the shared inline sign-in gate
  // (URL never changes).
  if (!authed) {
    return (
      <>
        <h1>In-class work</h1>
        <p className="muted" style={{ marginBottom: 20 }}>
          Live response collection. When your instructor opens a question for
          your section, it appears here. Sign in so your responses are credited
          to you.
        </p>
        <SignInCard
          onSignedIn={() => {
            setLoading(true);
            void recheckAuth();
          }}
        />
      </>
    );
  }

  // The handle — NOT the code — is what work is credited to, and it is what the
  // account menu shows (2026-08-17). The pre-cutover copy here said "credited
  // via your access code — it's in the account menu", which was false on both
  // counts and contradicted /help, /me and the setup pill.
  const SignedIn = (
    <div className="identity-confirmed">
      <div>
        <div className="who">
          Signed in
          {authQ.identity ? (
            <>
              {" · "}
              <span className="account-handle">{authQ.identity.handle}</span>
            </>
          ) : null}
          {sectionLabel ? ` · ${sectionLabel}` : ""}
        </div>
        <div className="small muted">
          Your responses are credited to your handle — it&apos;s in the account
          menu in the top bar, where you can also sign out.
        </div>
      </div>
    </div>
  );

  // Closed / waiting screen (authed but no live question).
  if (loading || !live) {
    return (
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
    );
  }

  const warn = remainingMs != null && remainingMs <= 60_000;

  return (
    <>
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

        <div className="qcontent" {...blockSurfaceHandlers(BLOCK, notify)}>
          <PromptView text={live.prompt} />
        </div>
        {live.inputs && <InputsBox md={live.inputs} />}

        <FreeTextNotice />

        <div className="stack" style={{ marginTop: 8 }}>
          {live.fields.map((f) => (
            <QuestionField
              key={f.id}
              field={f}
              value={answers[f.id] ?? ""}
              onChange={onAnswer}
              disabled={expired}
              onPasteBlocked={() => notify(BLOCK.pasteCode)}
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
            <span className="good">Time&apos;s up — your response was submitted.</span>
          )}
        </div>

        {/* Drafts count: the tally includes saved-but-unsubmitted answers and
            close auto-finalizes them (lib/class tally.ts + sessions.ts). */}
        {!finalized && !expired && (
          <p className="small muted" style={{ marginTop: 8 }}>
            Saved answers are recorded even if you don&apos;t tap Submit.
          </p>
        )}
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

      {toast && <div className={`toast ${toast.kind}`} role="status">{toast.msg}</div>}
    </>
  );
}
