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
  /** Owner-prefixed slug of the module actually being served (202620). */
  current_slug: string | null;
  /** "owned" = this section's instructor authored it; "default" = fell back to
   *  the course-default owner's bank. */
  current_tier: "owned" | "default" | null;
}

interface ScheduleEntry {
  quiz_number: number;
  advance_at: string; // Pacific wall-clock "YYYY-MM-DDTHH:MM"
}

/** One row from GET /api/admin/quiz/sample-settings (lib/quiz/sampleSettings). */
interface SampleSettingsRow {
  module_id: string;
  quiz_number: number;
  label: string;
  required_count: number; // seed S (Σ draws)
  sample_size_override: number | null;
  expected_samples: number;
  pool_size: number;
  sample_size: number; // S = override ?? seed
  samples_supported: number; // ceil(pool / S)
  effective_expected: number; // E_eff = min(E, supported)
  required_total: number; // R = min(S × E, pool)
}

interface SampleSettingsResponse {
  ok?: boolean;
  rows: SampleSettingsRow[];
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
                  {/* Name the exact VARIANT, not just the number: with
                      per-instructor banks "Quiz 1" is ambiguous, so show the
                      owner-prefixed slug (ya-quiz-01 vs ps-quiz-01) and flag
                      when this section is falling back to the course default
                      because its own instructor has not authored this week. */}
                  <td>
                    {r.current != null ? `Quiz ${r.current}` : "—"}
                    {r.current_slug ? (
                      <>
                        <br />
                        <code className="small">{r.current_slug}</code>
                        {r.current_tier === "default" ? (
                          <span
                            className="muted small"
                            title="This section's own instructor has no variant for this quiz number, so it is serving the course default bank."
                          >
                            {" "}
                            (course default)
                          </span>
                        ) : (
                          <span className="muted small"> (own)</span>
                        )}
                      </>
                    ) : null}
                  </td>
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

      <SampleSettingsCard />
    </>
  );
}

// -----------------------------------------------------------------------------
// Sample quiz settings (per quiz) — SAMPLE_QUIZZES_PLAN.md "Admin control".
// Per-module runtime sizing knobs in app-owned modules columns (re-seeding
// never clobbers them): override for the per-sample size S (blank = the
// seed's Σ draws) and expected_samples E. The computed columns make an
// R-collapse visible AT EDIT TIME: "supports K samples" warns when the pool
// can't fill E samples (settings still save — E_eff caps the ladder), and
// "required total" is the participation target R students must reach.
// -----------------------------------------------------------------------------

/** In-progress input text per module (unparsed, so partial typing survives). */
interface SampleEdit {
  override: string;
  expected: string;
}

function SampleSettingsCard() {
  const { data, error: loadErr, retry: load, setData } =
    useApiGet<SampleSettingsResponse>("/api/admin/quiz/sample-settings");
  const [edits, setEdits] = useState<Record<string, SampleEdit>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busyModule, setBusyModule] = useState<string | null>(null);

  const editFor = (r: SampleSettingsRow): SampleEdit =>
    edits[r.module_id] ?? {
      override: r.sample_size_override == null ? "" : String(r.sample_size_override),
      expected: String(r.expected_samples),
    };

  const save = async (r: SampleSettingsRow) => {
    const edit = editFor(r);
    // Blank override = use the seed; everything else is validated server-side
    // (bad_settings for non-integers / out of 1..50 / 1..200).
    const override = edit.override.trim() === "" ? null : Number(edit.override);
    const expected = Number(edit.expected);
    setBusyModule(r.module_id);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/quiz/sample-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module_id: r.module_id,
          sample_size_override: override,
          expected_samples: expected,
        }),
      });
      const d = (await res.json().catch(() => null)) as {
        ok?: boolean;
        row?: SampleSettingsRow;
        error?: string;
      } | null;
      if (!res.ok || !d?.ok || !d.row) {
        setNotice(`Could not save Quiz ${r.quiz_number} (${d?.error ?? res.status}).`);
        return;
      }
      const row = d.row;
      // The POST returns the refreshed computed row — patch it in place.
      setData((prev) =>
        prev
          ? { ...prev, rows: prev.rows.map((x) => (x.module_id === row.module_id ? row : x)) }
          : prev
      );
      setEdits((p) => {
        const next = { ...p };
        delete next[r.module_id];
        return next;
      });
      setNotice(
        `Quiz ${r.quiz_number} saved: ${row.sample_size} question(s) per sample × ` +
          `${row.expected_samples} expected → required total ${row.required_total}` +
          (row.samples_supported < row.expected_samples
            ? ` — pool only supports ${row.samples_supported} sample(s), so students see “of ${row.effective_expected}”.`
            : ".")
      );
    } catch {
      setNotice(`Could not save Quiz ${r.quiz_number} — network problem.`);
    } finally {
      setBusyModule(null);
    }
  };

  if (loadErr && !data) {
    return (
      <div className="card">
        <p className="admin-error" role="alert">
          Couldn&rsquo;t load the sample quiz settings.
        </p>
        <button type="button" className="btn btn-small" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="card">
        <h2>Sample quiz settings (per quiz)</h2>
        <p className="muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Sample quiz settings (per quiz)</h2>
      <p className="small muted">
        Each quiz&rsquo;s pool is chunked into sample quizzes of <strong>S</strong> questions
        (blank override = the seed&rsquo;s size); completing the first <strong>expected</strong>{" "}
        samples counts for participation. These knobs live in app-owned columns —{" "}
        <strong>re-seeding a bank never clobbers them</strong>. Watch{" "}
        <em>required total</em> when editing: that is the number of questions students must
        commit (capped by the pool, so completion stays reachable).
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
              <th>Quiz</th>
              <th>Label</th>
              <th>Seed sample size</th>
              <th>Override</th>
              <th>Expected samples</th>
              <th>Pool</th>
              <th>Supports</th>
              <th>Required total</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => {
              const edit = editFor(r);
              const shortfall = r.samples_supported < r.expected_samples;
              return (
                <tr key={r.module_id}>
                  <td>Quiz {r.quiz_number}</td>
                  <td className="muted small">{r.label}</td>
                  <td>{r.required_count}</td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      placeholder="seed"
                      aria-label={`Sample size override for Quiz ${r.quiz_number} (blank = seed size ${r.required_count})`}
                      value={edit.override}
                      style={{ width: "5em" }}
                      onChange={(e) =>
                        setEdits((p) => ({
                          ...p,
                          [r.module_id]: { ...edit, override: e.target.value },
                        }))
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      aria-label={`Expected samples for Quiz ${r.quiz_number}`}
                      value={edit.expected}
                      style={{ width: "5em" }}
                      onChange={(e) =>
                        setEdits((p) => ({
                          ...p,
                          [r.module_id]: { ...edit, expected: e.target.value },
                        }))
                      }
                    />
                  </td>
                  <td>{r.pool_size}</td>
                  <td className={shortfall ? "admin-diverge" : "muted small"}>
                    supports {r.samples_supported}
                    {shortfall && (
                      <span
                        title={`The pool can only fill ${r.samples_supported} of the ${r.expected_samples} expected samples — students see “of ${r.effective_expected}”. Seed more questions or lower the expectation.`}
                        aria-label="pool smaller than expected samples"
                      >
                        {" "}
                        ⚠
                      </span>
                    )}
                  </td>
                  <td>required total: {r.required_total}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={busyModule === r.module_id}
                      onClick={() => void save(r)}
                    >
                      Save
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
