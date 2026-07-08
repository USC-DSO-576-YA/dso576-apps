"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import McqTally from "./McqTally";
import LaunchCard from "./LaunchCard";
import SessionsCard from "./SessionsCard";
import { fmtRemaining, useLiveCountdown, useServerClock } from "@/components/shared/useServerClock";
import { useAdaptivePoll } from "@/components/shared/useAdaptivePoll";
import {
  defaultRunLabel,
  mergeMonitor,
  type AdminState,
  type LaunchTarget,
  type Monitor,
  type MonitorPayload,
  type SectionItem,
  type SessionItem,
} from "./liveClass";

// The Live Class tab (plan §6, DEFAULT tab): section picker (scope-filtered
// server-side) → question picker from the bank → preview → "Open N minutes";
// live monitor (countdown, tally, per-field responses, non-submitters,
// extend / close-now); Sessions table with per-session CSV download.
// Types + pure helpers live in ./liveClass.ts; the tally, launch preview and
// sessions table in ./McqTally.tsx, ./LaunchCard.tsx, ./SessionsCard.tsx.
//
// Ported from in_class_work_app AdminLive.tsx. The QR/join overlay DIED with
// the multi-domain world (plan §3 — one domain now, students are signed in).
// Login/tab chrome lives in AdminShell; this component is only the tab body.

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
  const live = state?.live ?? null;
  // Server-authoritative countdown (shared hook; offset from state.server_now).
  const clock = useServerClock(state?.server_now ?? null);
  const remaining = useLiveCountdown(clock, live?.closes_at ?? null) ?? 0;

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

  // Incremental monitor poll (2026-07 load reduction): after the first full
  // fetch, each poll sends ?since=<cursor> and merges only the changed rows —
  // the old monitor re-pulled every student's full responses every 4s. The
  // cursor + the held monitor live in refs (keyed to the session) so a merge
  // never races state; a server total mismatch drops the cursor and refetches.
  const monitorRef = useRef<{ sid: string; cursor: string | null; monitor: Monitor } | null>(null);
  const resetMonitor = useCallback(() => {
    monitorRef.current = null;
    setMonitor(null);
  }, []);
  const loadMonitor = useCallback(async (sessionId: string, forceFull = false) => {
    const held = monitorRef.current;
    const since =
      !forceFull && held && held.sid === sessionId ? held.cursor : null;
    const res = await fetch(
      `/api/admin/class/submissions?session=${encodeURIComponent(sessionId)}` +
        (since ? `&since=${encodeURIComponent(since)}` : ""),
      { cache: "no-store" }
    );
    if (!res.ok) return;
    const payload = (await res.json()) as MonitorPayload;
    const prev = since && monitorRef.current?.sid === sessionId
      ? monitorRef.current.monitor
      : null;
    const { monitor: merged, needsFull } = mergeMonitor(prev, payload);
    if (needsFull) {
      monitorRef.current = null;
      void loadMonitor(sessionId, true);
      return;
    }
    monitorRef.current = { sid: sessionId, cursor: payload.cursor, monitor: merged };
    setMonitor(merged);
  }, []);

  // Session changed (or ended): drop the held monitor + cursor BEFORE the
  // poll below fires its immediate full fetch for the new session.
  const liveSessionId = state?.live?.session_id ?? null;
  useEffect(() => {
    resetMonitor();
  }, [liveSessionId, resetMonitor]);

  // Adaptive cadence (docs/ARCHITECTURE.md §3 "Live-class polling"): state +
  // sessions at 5s while this section has a live question, 15s idle; the
  // monitor at 5s (it only runs while live); everything pauses while the tab
  // is hidden and catch-up-polls on visible.
  useAdaptivePoll(
    () => {
      void loadState(selectedSection);
      void loadSessions();
    },
    {
      enabled: true,
      live: Boolean(state?.live),
      liveMs: 5000,
      idleMs: 15_000,
      resetKey: selectedSection,
    }
  );
  useAdaptivePoll(
    () => {
      if (liveSessionId) void loadMonitor(liveSessionId);
    },
    {
      enabled: liveSessionId !== null,
      live: true,
      liveMs: 5000,
      idleMs: 5000,
      resetKey: liveSessionId,
    }
  );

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
              resetMonitor();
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
        <LaunchCard
          launch={launch}
          sectionLabel={sectionLabelById.get(selectedSection) ?? selectedSection}
          sectionSelected={Boolean(selectedSection)}
          minutes={launchMinutes}
          setMinutes={setLaunchMinutes}
          label={launchLabel}
          setLabel={setLaunchLabel}
          title={launchTitle}
          setTitle={setLaunchTitle}
          onOpen={() => void confirmOpen()}
          onCancel={() => setLaunch(null)}
        />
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
      <SessionsCard sessions={sessions} sectionLabelById={sectionLabelById} />
    </>
  );
}
