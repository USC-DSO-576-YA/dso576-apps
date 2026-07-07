"use client";

import { useCallback, useEffect, useState } from "react";

// The admin Overview tab (plan §6): headline counts (students · sections with
// their enrollment lock state + current quiz · sessions today), the
// CHECK-INS FEED (latest check-in per student, newest first, scope-filtered,
// struggling highlighted), and pointer cards into the working tabs.

interface OverviewSection {
  id: string;
  label: string;
  instructor_name: string | null;
  enrollment_open: boolean;
  current_quiz: number | null;
  student_count: number;
}

interface FeedRow {
  student_id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  status: string;
  message: string | null;
  created_at: string;
}

interface Overview {
  students_total: number;
  sessions_today: number;
  live_now: number;
  sections: OverviewSection[];
  checkins: FeedRow[];
}

function fmtWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      timeZone: "America/Los_Angeles",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function statusMeta(status: string): { label: string; cls: string } {
  switch (status) {
    case "struggling":
      return { label: "Struggling", cls: "feed-struggling" };
    case "getting_by":
      return { label: "Getting by", cls: "feed-getting-by" };
    default:
      return { label: "Going well", cls: "feed-going-well" };
  }
}

export default function OverviewTab({
  onGoTo,
}: {
  onGoTo: (tab: "Live Class" | "Roster" | "Quizzes") => void;
}) {
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as
        | ({ ok?: boolean; error?: string } & Overview)
        | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "load_failed");
      setData(body);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "load_failed");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (err) return <p className="admin-error">Error: {err}</p>;
  if (!data)
    return (
      <p className="muted" role="status">
        Loading overview…
      </p>
    );

  const strugglingCount = data.checkins.filter((c) => c.status === "struggling").length;

  return (
    <div className="admin-overview">
      <div className="admin-stat-row">
        <div className="card admin-stat">
          <div className="admin-stat-num">{data.students_total}</div>
          <div className="admin-stat-label">students in scope</div>
        </div>
        <div className="card admin-stat">
          <div className="admin-stat-num">{data.sections.length}</div>
          <div className="admin-stat-label">
            sections · {data.sections.filter((s) => s.enrollment_open).length} enrolling
          </div>
        </div>
        <div className="card admin-stat">
          <div className="admin-stat-num">{data.sessions_today}</div>
          <div className="admin-stat-label">
            class sessions today{data.live_now > 0 ? ` · ${data.live_now} open` : ""}
          </div>
        </div>
        <div className="card admin-stat">
          <div className="admin-stat-num">{strugglingCount}</div>
          <div className="admin-stat-label">checked in struggling</div>
        </div>
      </div>

      <div className="card admin-spread">
        <h2>Sections</h2>
        <button type="button" className="btn btn-small" onClick={() => void load()}>
          Refresh
        </button>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Section</th>
              <th>Instructor</th>
              <th>Students</th>
              <th>Current quiz</th>
              <th>Enrollment</th>
            </tr>
          </thead>
          <tbody>
            {data.sections.map((s) => (
              <tr key={s.id}>
                <td>{s.label}</td>
                <td className="small">{s.instructor_name ?? "—"}</td>
                <td>{s.student_count}</td>
                <td>{s.current_quiz === null ? "—" : `Quiz ${s.current_quiz}`}</td>
                <td>
                  <span
                    className={
                      s.enrollment_open ? "admin-pill enroll-open" : "admin-pill enroll-locked"
                    }
                  >
                    {s.enrollment_open ? "Open — phase 1" : "Locked — phase 2"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Check-ins</h2>
        <p className="muted small">
          Latest check-in per student, newest first. Full history is in each student&apos;s
          dossier.
        </p>
        {data.checkins.length === 0 ? (
          <p className="muted">No check-ins yet.</p>
        ) : (
          <ul className="admin-feed">
            {data.checkins.map((c) => {
              const meta = statusMeta(c.status);
              return (
                <li
                  key={c.student_id}
                  className={`admin-feed-item ${meta.cls}${
                    c.status === "struggling" ? " highlight" : ""
                  }`}
                >
                  <span className={`admin-dot dot-${c.status.replace(/_/g, "-")}`}>●</span>
                  <div className="admin-feed-main">
                    <a href={`/admin/student/${c.student_id}`} className="admin-student-link">
                      {c.name}
                    </a>{" "}
                    <span className="admin-feed-status">{meta.label}</span>
                    {c.message && <div className="admin-feed-msg">“{c.message}”</div>}
                  </div>
                  <span className="admin-feed-when muted small">{fmtWhen(c.created_at)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="admin-pointer-row">
        <button type="button" className="card admin-pointer" onClick={() => onGoTo("Roster")}>
          <strong>Roster →</strong>
          <span className="muted small">
            participation columns, codes, GitHub fixes, CSV import/export, enrollment lock
          </span>
        </button>
        <button type="button" className="card admin-pointer" onClick={() => onGoTo("Live Class")}>
          <strong>Live Class →</strong>
          <span className="muted small">open a question, monitor, session CSVs</span>
        </button>
        <button type="button" className="card admin-pointer" onClick={() => onGoTo("Quizzes")}>
          <strong>Quizzes →</strong>
          <span className="muted small">current vs schedule, set overrides</span>
        </button>
      </div>
    </div>
  );
}
