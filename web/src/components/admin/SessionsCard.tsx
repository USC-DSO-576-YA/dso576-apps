"use client";

import { Fragment, useEffect, useState } from "react";
import CopyHandle from "./CopyHandle";
import { buildSessionDigest, type Monitor, type SessionItem } from "./liveClass";

// Past sessions + per-session CSV export (split out of LiveClassTab.tsx).
// Each row expands in-place into a RESPONSE DIGEST — the end-of-session
// reflection answers readable in-app after close, per text field, newest
// first (the syllabus promise: this feedback shapes the next class). Data
// comes from the existing scope-checked live-monitor route; preview answers
// are marked "(preview)" (same treatment as the monitor) and never counted.

// Sensible cap per field — beyond it, the CSV has everything.
const DIGEST_CAP = 30;

function Digest({ sessionId }: { sessionId: string }) {
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let alive = true;
    setMonitor(null);
    setErr(false);
    fetch(`/api/admin/class/submissions?session=${encodeURIComponent(sessionId)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("load_failed");
        const body = (await res.json()) as Monitor;
        if (alive) setMonitor(body);
      })
      .catch(() => {
        if (alive) setErr(true);
      });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  if (err) return <p className="admin-error small">Couldn&rsquo;t load the responses.</p>;
  if (!monitor) return <p className="muted small">Loading responses…</p>;

  const digest = buildSessionDigest(monitor);
  if (digest.length === 0) {
    return (
      <p className="muted small">
        No text or code fields in this question — use the CSV for the raw MCQ picks.
      </p>
    );
  }

  return (
    <div className="admin-subs">
      {digest.map((f) => (
        <div key={f.id}>
          <p className="small">
            <strong>{f.label}</strong>{" "}
            <span className="muted">
              — {f.count} answer{f.count === 1 ? "" : "s"}, newest first
            </span>
          </p>
          {f.answers.length === 0 && <p className="muted small">No answers.</p>}
          {f.answers.slice(0, DIGEST_CAP).map((a) => (
            <div key={a.account_id} className="admin-sub-resp">
              {/* Code answers render as a mono block (typed Python). */}
              {f.type === "code" ? <pre className="class-code-resp">{a.text}</pre> : a.text}{" "}
              <span className="muted small">
                — <CopyHandle handle={a.handle} />
                {a.is_preview && <span className="admin-pill preview">preview</span>}
              </span>
            </div>
          ))}
          {f.answers.length > DIGEST_CAP && (
            <p className="muted small">
              Showing the {DIGEST_CAP} newest — download the CSV for all{" "}
              {f.answers.length}.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

export default function SessionsCard({
  sessions,
  sectionLabelById,
}: {
  sessions: SessionItem[];
  sectionLabelById: Map<string, string>;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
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
                <Fragment key={s.id}>
                  <tr>
                    <td>
                      {new Date(s.opened_at).toLocaleString()}
                      {s.live && <span className="admin-pill live">live</span>}
                      {s.is_warmup && <span className="admin-pill warmup">warm-up</span>}
                    </td>
                    <td>{sectionLabelById.get(s.section_id) ?? s.section_id}</td>
                    <td>{s.label ? <code>{s.label}</code> : <span className="muted">—</span>}</td>
                    <td>{s.title}</td>
                    <td>{s.submission_count}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-small"
                        aria-expanded={expanded === s.id}
                        onClick={() => setExpanded((cur) => (cur === s.id ? null : s.id))}
                      >
                        {expanded === s.id ? "Hide" : "Responses"}
                      </button>{" "}
                      <a
                        className="btn btn-small"
                        href={`/api/admin/class/export?session=${s.id}`}
                        download
                      >
                        CSV
                      </a>
                    </td>
                  </tr>
                  {expanded === s.id && (
                    <tr>
                      <td colSpan={6}>
                        <Digest sessionId={s.id} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
