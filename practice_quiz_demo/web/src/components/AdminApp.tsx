"use client";

import { useEffect, useState, useCallback } from "react";
import { REAL_SECTIONS, pacificWallClock, type RealSectionId } from "@/data/schedule";

interface ScheduleEntry {
  quiz_number: number;
  advance_at: string; // Pacific wall-clock "YYYY-MM-DDTHH:MM"
}

interface Student {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  code: string | null;
}
interface SectionRow {
  id: string;
  label: string;
  is_real: boolean;
  current_quiz_number: number | null;
  current_slug: string | null;
}
interface ProgressRow {
  student_id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  code: string | null;
  homework_committed: number;
  pool_committed: number;
  required_count: number;
  last_activity: string | null;
  status: "not_started" | "behind" | "done";
}

const QUIZ_NUMBERS = Array.from({ length: 13 }, (_, i) => i + 1);
const SECTION_NAMES: Record<string, string> = {
  mon_wed: "Mon/Wed",
  tue_thu: "Tue/Thu",
  debug: "Debug",
};

export default function AdminApp() {
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/students", { cache: "no-store" });
      setAuthed(res.ok);
      setChecking(false);
    })();
  }, []);

  if (checking) {
    return (
      <div className="card">
        <p className="muted">Checking your admin session…</p>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="card">
        <h1>Instructor admin</h1>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setLoginError(null);
            const res = await fetch("/api/admin/login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ password }),
            });
            if (res.ok) setAuthed(true);
            else setLoginError("Incorrect password.");
          }}
        >
          <label htmlFor="pw">Admin password</label>
          <input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {loginError && <p className="error small" style={{ marginTop: 8 }}>{loginError}</p>}
          <div style={{ marginTop: 16 }}>
            <button type="submit">Log in</button>
          </div>
        </form>
      </div>
    );
  }

  return <AdminDashboard />;
}

function AdminDashboard() {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <div className="card">
        <h1>Instructor admin</h1>
        <p className="muted small">
          Flip which quiz each section sees, manage the roster + codes, and watch per-quiz progress.
        </p>
        {msg && <p className="good small">{msg}</p>}
      </div>
      <SectionSwitcher setMsg={setMsg} />
      <ScheduleEditor setMsg={setMsg} />
      <Roster setMsg={setMsg} />
      <ProgressPanel />
      <DebugCodes />
    </>
  );
}

// ---------------------------------------------------------------------------
function SectionSwitcher({ setMsg }: { setMsg: (s: string) => void }) {
  const [sections, setSections] = useState<SectionRow[]>([]);
  const [scheduled, setScheduled] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/sections", { cache: "no-store" });
    if (res.ok) {
      const body = (await res.json()) as { sections: SectionRow[]; scheduled: Record<string, number> };
      setSections(body.sections);
      setScheduled(body.scheduled);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const setQuiz = async (sectionId: string, quizNumber: number) => {
    const res = await fetch("/api/admin/sections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section_id: sectionId, quiz_number: quizNumber }),
    });
    if (res.ok) {
      setMsg(`${SECTION_NAMES[sectionId] ?? sectionId} set to Quiz ${quizNumber}.`);
      await load();
    } else setMsg("Could not set the section's quiz.");
  };

  return (
    <div className="card">
      <h2>Section switcher</h2>
      <p className="muted small">
        Each section&apos;s students see its current quiz. Setting it here flips the whole section at
        once (no redeploy). The cron also auto-advances at class time.
      </p>
      <table>
        <thead>
          <tr>
            <th>Section</th>
            <th>Current quiz</th>
            <th>Schedule says</th>
            <th>Set</th>
          </tr>
        </thead>
        <tbody>
          {sections
            .filter((s) => s.is_real)
            .map((s) => {
              const diverges = scheduled[s.id] != null && scheduled[s.id] !== s.current_quiz_number;
              return (
                <tr key={s.id}>
                  <td>{s.label}</td>
                  <td>{s.current_quiz_number ?? "—"}</td>
                  <td className={diverges ? "error small" : "muted small"}>
                    {scheduled[s.id] ?? "—"}
                    {diverges ? " ⚠︎" : ""}
                  </td>
                  <td>
                    <div className="row">
                      <select
                        value={pending[s.id] ?? s.current_quiz_number ?? 1}
                        onChange={(e) =>
                          setPending((p) => ({ ...p, [s.id]: Number(e.target.value) }))
                        }
                      >
                        {QUIZ_NUMBERS.map((n) => (
                          <option key={n} value={n}>
                            Quiz {n}
                          </option>
                        ))}
                      </select>
                      <button
                        className="secondary"
                        onClick={() => setQuiz(s.id, pending[s.id] ?? s.current_quiz_number ?? 1)}
                      >
                        Set
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Active quiz for a section per its schedule entries: highest quiz whose
// advance_at (Pacific wall-clock) has passed; floors at 1. Mirrors
// resolveActiveQuiz / resolveActiveQuizFromEntries on the server.
function activeQuizFor(entries: ScheduleEntry[], nowPacific: string): number {
  let active = 1;
  for (const e of [...entries].sort((a, b) => a.quiz_number - b.quiz_number)) {
    if (e.advance_at <= nowPacific) active = e.quiz_number;
  }
  return active;
}

function ScheduleEditor({ setMsg }: { setMsg: (s: string) => void }) {
  const [schedule, setSchedule] = useState<Record<RealSectionId, ScheduleEntry[]> | null>(null);
  const [saving, setSaving] = useState<RealSectionId | null>(null);
  const nowPacific = pacificWallClock();

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/schedule", { cache: "no-store" });
    if (res.ok) {
      const body = (await res.json()) as { schedule: Record<RealSectionId, ScheduleEntry[]> };
      setSchedule(body.schedule);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const editEntry = (section: RealSectionId, quizNumber: number, advanceAt: string) => {
    setSchedule((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [section]: prev[section].map((e) =>
          e.quiz_number === quizNumber ? { ...e, advance_at: advanceAt } : e
        ),
      };
    });
  };

  const save = async (section: RealSectionId) => {
    if (!schedule) return;
    setSaving(section);
    const res = await fetch("/api/admin/schedule", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section_id: section, entries: schedule[section] }),
    });
    setSaving(null);
    if (res.ok) {
      const body = (await res.json()) as { schedule: Record<RealSectionId, ScheduleEntry[]> };
      setSchedule(body.schedule);
      setMsg(`${SECTION_NAMES[section] ?? section} schedule saved.`);
    } else {
      setMsg("Could not save the schedule (check the dates).");
    }
  };

  return (
    <div className="card">
      <h2>Advance schedule</h2>
      <p className="muted small">
        The cron auto-advances each section to the latest quiz whose date has passed
        (Pacific time); leave gaps for breaks. Times are Pacific wall-clock and are
        DST-safe. Edits take effect on the next cron run (or use the Section switcher
        above to flip immediately).
      </p>
      {!schedule ? (
        <p className="muted small" style={{ marginTop: 12 }}>Loading schedule…</p>
      ) : (
        REAL_SECTIONS.map((section) => {
          const entries = schedule[section] ?? [];
          const active = activeQuizFor(entries, nowPacific);
          return (
            <div key={section} style={{ marginTop: 16 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3 style={{ margin: 0 }}>{SECTION_NAMES[section] ?? section}</h3>
                <span className="muted small">Active now: Quiz {active}</span>
              </div>
              <table style={{ marginTop: 8 }}>
                <thead>
                  <tr>
                    <th>Quiz</th>
                    <th>Advances at (Pacific)</th>
                  </tr>
                </thead>
                <tbody>
                  {[...entries]
                    .sort((a, b) => a.quiz_number - b.quiz_number)
                    .map((e) => (
                      <tr key={e.quiz_number}>
                        <td>
                          Quiz {e.quiz_number}
                          {e.quiz_number === active ? " ✓" : ""}
                        </td>
                        <td>
                          <input
                            type="datetime-local"
                            value={e.advance_at}
                            onChange={(ev) =>
                              editEntry(section, e.quiz_number, ev.target.value)
                            }
                          />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <div className="row" style={{ marginTop: 8 }}>
                <button onClick={() => save(section)} disabled={saving === section}>
                  {saving === section ? "Saving…" : `Save ${SECTION_NAMES[section] ?? section} schedule`}
                </button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function Roster({ setMsg }: { setMsg: (s: string) => void }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [section, setSection] = useState("mon_wed");
  const [csv, setCsv] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/admin/students", { cache: "no-store" });
    if (res.ok) {
      const body = (await res.json()) as { students: Student[] };
      setStudents(body.students);
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const addOne = async () => {
    if (!name.trim()) return;
    const res = await fetch("/api/admin/students", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, section }),
    });
    if (res.ok) {
      setName("");
      setEmail("");
      setMsg(`Added ${name}.`);
      await load();
    } else setMsg("Could not add student (check name + section).");
  };

  const importCsv = async () => {
    if (!csv.trim()) return;
    const res = await fetch("/api/admin/roster", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      imported?: unknown[];
      errors?: string[];
    };
    if (res.ok && body.ok) {
      setMsg(`Imported ${body.imported?.length ?? 0} students${body.errors?.length ? ` (${body.errors.length} skipped)` : ""}.`);
      setCsv("");
      await load();
    } else {
      setMsg(`Import failed: ${(body.errors ?? ["unknown error"]).join("; ")}`);
    }
  };

  const downloadCodes = () => {
    const lines = ["name,email,section,code"];
    for (const s of students) {
      lines.push(
        [s.name, s.email ?? "", s.section_id ?? "", s.code ?? ""]
          .map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "codes.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="card">
      <h2>Roster &amp; codes</h2>
      <div className="row">
        <input type="text" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input type="email" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
        <select value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="mon_wed">Mon/Wed</option>
          <option value="tue_thu">Tue/Thu</option>
        </select>
        <button onClick={addOne}>Add + mint code</button>
      </div>

      <div style={{ marginTop: 16 }}>
        <label htmlFor="csv">Bulk import (CSV: name,email,section)</label>
        <textarea
          id="csv"
          value={csv}
          placeholder={"Ada Lovelace,ada@usc.edu,mon_wed\nAlan Turing,alan@usc.edu,tue_thu"}
          onChange={(e) => setCsv(e.target.value)}
          style={{ minHeight: 90 }}
        />
        <div className="row" style={{ marginTop: 8 }}>
          <button onClick={importCsv}>Import roster</button>
          <button className="secondary" onClick={downloadCodes} disabled={students.length === 0}>
            Download codes.csv
          </button>
        </div>
      </div>

      {loading ? (
        <p className="muted small" style={{ marginTop: 16 }}>Loading roster…</p>
      ) : students.length === 0 ? (
        <p className="muted small" style={{ marginTop: 16 }}>No students yet.</p>
      ) : (
        <table style={{ marginTop: 16 }}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Section</th>
              <th>Code</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td className="small muted">{s.email ?? "—"}</td>
                <td className="small">{SECTION_NAMES[s.section_id ?? ""] ?? s.section_id ?? "—"}</td>
                <td><CodeCell student={s} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Per-row access code: revealed/copied on demand. Codes are already exportable
// via "Download codes.csv", so click-to-reveal is no weaker. Fetches from
// /api/admin/codes (which returns the student's existing code) when the bulk
// roster load didn't include it.
function CodeCell({ student }: { student: Student }) {
  const [code, setCode] = useState<string | null>(student.code);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const reveal = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch("/api/admin/codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_ids: [student.id] }),
      });
      if (!res.ok) throw new Error("request failed");
      const body = (await res.json()) as { codes?: { student_id: string; code: string }[] };
      const found = body.codes?.find((c) => c.student_id === student.id);
      if (!found) throw new Error("no code");
      setCode(found.code);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — the code is visible to copy manually */
    }
  };

  if (!code) {
    return (
      <button className="secondary" onClick={reveal} disabled={loading}>
        {loading ? "Revealing…" : failed ? "Retry" : "Reveal"}
      </button>
    );
  }
  return (
    <span className="row" style={{ gap: 8, alignItems: "center" }}>
      <code>{code}</code>
      <button className="secondary" onClick={copy}>
        {copied ? "Copied ✓" : "Copy"}
      </button>
    </span>
  );
}

// ---------------------------------------------------------------------------
function ProgressPanel() {
  const [quiz, setQuiz] = useState(1);
  const [section, setSection] = useState("");
  const [rows, setRows] = useState<ProgressRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ quiz: String(quiz) });
    if (section) params.set("section", section);
    const res = await fetch(`/api/admin/progress?${params.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const body = (await res.json()) as { rows: ProgressRow[] };
      setRows(body.rows);
      setLoaded(true);
    }
  }, [quiz, section]);
  useEffect(() => {
    load();
  }, [load]);

  const zipHref = section
    ? `/api/admin/download?section=${encodeURIComponent(section)}&quiz=${quiz}`
    : null;

  return (
    <div className="card">
      <h2>Per-quiz progress</h2>
      <div className="row">
        <select value={quiz} onChange={(e) => setQuiz(Number(e.target.value))}>
          {QUIZ_NUMBERS.map((n) => (
            <option key={n} value={n}>Quiz {n}</option>
          ))}
        </select>
        <select value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">All sections</option>
          <option value="mon_wed">Mon/Wed</option>
          <option value="tue_thu">Tue/Thu</option>
        </select>
        <button className="secondary" onClick={load}>Refresh</button>
        {zipHref ? (
          <a className="button secondary" href={zipHref} download>
            Download all (.zip)
          </a>
        ) : (
          <button className="secondary" disabled title="Pick a specific section to download.">
            Download all (.zip)
          </button>
        )}
      </div>
      {!section && (
        <p className="muted small" style={{ marginTop: 8 }}>
          Pick a specific section to download all students&apos; work as a .zip.
        </p>
      )}
      {!loaded ? null : rows.length === 0 ? (
        <p className="muted small" style={{ marginTop: 12 }}>No students for this filter.</p>
      ) : (
        <table style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Section</th>
              <th>Homework</th>
              <th>Practiced</th>
              <th>Last activity</th>
              <th>Status</th>
              <th>Download</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.student_id}>
                <td>{r.name}</td>
                <td className="small">{SECTION_NAMES[r.section_id ?? ""] ?? "—"}</td>
                <td>{r.homework_committed} / {r.required_count}</td>
                <td>{r.pool_committed}</td>
                <td className="small muted">
                  {r.last_activity ? new Date(r.last_activity).toLocaleDateString() : "—"}
                </td>
                <td>
                  <span className={`status-${r.status}`}>
                    {r.status === "done" ? "✅ done" : r.status === "behind" ? "⏳ behind" : "— not started"}
                  </span>
                </td>
                <td>
                  {r.status === "not_started" || !r.section_id ? (
                    <span className="muted small">—</span>
                  ) : (
                    <a
                      className="button secondary tiny"
                      href={`/api/admin/download?section=${encodeURIComponent(r.section_id)}&quiz=${quiz}&student=${encodeURIComponent(r.student_id)}`}
                      download
                    >
                      .md
                    </a>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function DebugCodes() {
  const codes = QUIZ_NUMBERS.map((n) => ({ n, code: `DEBUG-${String(n).padStart(2, "0")}` }));
  return (
    <div className="card">
      <h2>Debug codes (preview)</h2>
      <p className="muted small">
        Each opens a fixed quiz forever (pinned, section <code>debug</code>, excluded from rosters and
        progress). Sign in on the student page with one of these to preview. Seed them with{" "}
        <code>seed_debug_codes.py</code>.
      </p>
      <table>
        <thead>
          <tr>
            <th>Quiz</th>
            <th>Code</th>
          </tr>
        </thead>
        <tbody>
          {codes.map((c) => (
            <tr key={c.code}>
              <td>Quiz {c.n}</td>
              <td><code>{c.code}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
