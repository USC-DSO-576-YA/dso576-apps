"use client";

import { useState } from "react";
import { useApiGet } from "@/components/shared/useApiGet";
import { QUIZ_COUNT } from "@/lib/quiz/quizzes";

// The Quizzes tab (plan §6): per-section Current quiz vs *Schedule says*
// (⚠ on divergence), one-click "Set to scheduled", and a manual override
// picker (any module) — all through POST /api/admin/quiz/set, which flows
// through setSectionQuiz and writes quiz_change_log. Below: the read-only
// advance schedule (quiz_schedule composed per section). Editing dates
// happens offline via data/quiz_schedule.csv + the sync script.
//
// Ported from practice_quiz_demo AdminApp.tsx (SectionSwitcher + ScheduleView).

interface StatusRow {
  section_id: string;
  label: string;
  instructor_name: string | null;
  meeting_days: string | null;
  meeting_time: string | null;
  current: number | null;
  scheduled: number | null;
  diverges: boolean;
  /** Real section whose schedule can't resolve (missing/malformed
   *  meeting_time or unseeded track) — it will NEVER auto-advance. */
  schedule_unresolvable: boolean;
}

interface ScheduleEntry {
  quiz_number: number;
  advance_at: string; // Pacific wall-clock "YYYY-MM-DDTHH:MM"
}

interface Status {
  ok?: boolean;
  rows: StatusRow[];
  schedule: Record<string, ScheduleEntry[]>;
  now_pacific: string;
}

const QUIZ_NUMBERS = Array.from({ length: QUIZ_COUNT }, (_, i) => i + 1);

function meetingLabel(r: StatusRow): string {
  if (!r.meeting_days) return "—";
  const days = r.meeting_days.replace("_", "/").replace(/\b\w/g, (c) => c.toUpperCase());
  return r.meeting_time ? `${days} ${r.meeting_time}` : days;
}

export default function QuizzesTab({ scope }: { scope: string }) {
  // Error + retry on failure (AccountsTab pattern) — never an eternal Loading….
  const { data: status, error: loadErr, retry: load } = useApiGet<Status>(
    "/api/admin/quiz/status"
  );
  const [pending, setPending] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busySection, setBusySection] = useState<string | null>(null);

  const setQuiz = async (row: StatusRow, quizNumber: number) => {
    setBusySection(row.section_id);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/quiz/set", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section_id: row.section_id, quiz_number: quizNumber }),
      });
      const d = (await res.json().catch(() => null)) as {
        ok?: boolean;
        from?: number | null;
        to?: number;
        error?: string;
      } | null;
      if (!res.ok || !d?.ok) {
        setNotice(`Could not set ${row.label} (${d?.error ?? res.status}).`);
        return;
      }
      setNotice(
        d.from === d.to
          ? `${row.label} already on Quiz ${d.to}.`
          : `${row.label}: Quiz ${d.from ?? "—"} → Quiz ${d.to}. Change logged; the homework week follows automatically.`
      );
      await load();
    } catch {
      setNotice(`Could not set ${row.label} — network problem.`);
    } finally {
      setBusySection(null);
    }
  };

  if (loadErr && !status) {
    return (
      <div className="card">
        <p className="admin-error" role="alert">
          Couldn&rsquo;t load the quiz status.
        </p>
        <button type="button" className="btn btn-small" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }
  if (!status) return <p className="muted">Loading…</p>;

  const rows = status.rows;

  return (
    <>
      <div className="card">
        <div className="admin-spread">
          <h2>Current quiz per section</h2>
          <span className="admin-scope-note">Scope: {scope}</span>
        </div>
        <p className="small muted">
          Each section&apos;s students see its current quiz. <strong>The homework week follows
          automatically</strong> — /hw keys off the same <code>current_module_id</code>, so setting
          a quiz here also flips that section&apos;s homework. Every change is written to the
          <code> quiz_change_log</code> paper trail. The cron auto-advances on schedule; ⚠ marks a
          section that has diverged from what the schedule says.
        </p>
        {notice && (
          <p className="admin-notice" role="status">
            {notice}
          </p>
        )}
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Section</th>
                <th>Meets</th>
                <th>Current</th>
                <th>Schedule says</th>
                <th>Set</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.section_id} className={r.diverges ? "diverges" : undefined}>
                  <td>
                    {r.label}
                    {r.instructor_name ? (
                      <span className="muted small"> — {r.instructor_name}</span>
                    ) : (
                      <span className="muted small"> — shared</span>
                    )}
                  </td>
                  <td className="muted small">{meetingLabel(r)}</td>
                  <td>{r.current != null ? `Quiz ${r.current}` : "—"}</td>
                  <td
                    className={
                      r.diverges || r.schedule_unresolvable ? "admin-diverge" : "muted small"
                    }
                  >
                    {r.scheduled != null ? `Quiz ${r.scheduled}` : "—"}
                    {r.diverges && (
                      <span title="Current differs from the schedule" aria-label="diverges">
                        {" "}
                        ⚠
                      </span>
                    )}
                    {r.schedule_unresolvable && (
                      <span
                        title="This section's schedule can't be resolved (missing/invalid meeting time, or an unseeded track). Fix meeting_time / seed data/quiz_schedule.csv — until then, advance it manually here."
                        aria-label="schedule unresolvable"
                      >
                        {" "}
                        ⚠ no meeting time — never auto-advances
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="admin-row">
                      {r.diverges && r.scheduled != null && (
                        <button
                          type="button"
                          className="btn btn-primary btn-small"
                          disabled={busySection === r.section_id}
                          onClick={() => void setQuiz(r, r.scheduled!)}
                        >
                          Set to scheduled ({r.scheduled})
                        </button>
                      )}
                      <select
                        aria-label={`Override quiz for ${r.label}`}
                        value={pending[r.section_id] ?? r.current ?? 1}
                        onChange={(e) =>
                          setPending((p) => ({ ...p, [r.section_id]: Number(e.target.value) }))
                        }
                      >
                        {QUIZ_NUMBERS.map((n) => (
                          <option key={n} value={n}>
                            Quiz {n}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-small"
                        disabled={busySection === r.section_id}
                        onClick={() => void setQuiz(r, pending[r.section_id] ?? r.current ?? 1)}
                      >
                        Set
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2>Advance schedule (read-only)</h2>
        <p className="small muted">
          The cron auto-advances each section to the latest quiz whose date has passed (Pacific,
          DST-safe; advance time = the section&apos;s meeting time). To change dates, edit{" "}
          <code>data/quiz_schedule.csv</code> and run the sync script — there is no in-app editor.
          Use the table above to flip a section immediately.
        </p>
        {Object.keys(status.schedule).length === 0 ? (
          <p className="muted small">No schedule rows.</p>
        ) : (
          rows
            .filter((r) => (status.schedule[r.section_id] ?? []).length > 0)
            .map((r) => {
              const entries = status.schedule[r.section_id];
              return (
                <div key={r.section_id} className="admin-schedule-block">
                  <div className="admin-spread">
                    <h3>
                      {r.label}
                      <span className="muted small"> · {meetingLabel(r)}</span>
                    </h3>
                    <span className="muted small">
                      Schedule says now: {r.scheduled != null ? `Quiz ${r.scheduled}` : "—"}
                    </span>
                  </div>
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Quiz</th>
                          <th>Advances at (Pacific)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((e) => (
                          <tr
                            key={e.quiz_number}
                            className={
                              e.advance_at <= status.now_pacific ? "admin-past" : undefined
                            }
                          >
                            <td>Quiz {e.quiz_number}</td>
                            <td>{e.advance_at.replace("T", " at ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
        )}
      </div>
    </>
  );
}
