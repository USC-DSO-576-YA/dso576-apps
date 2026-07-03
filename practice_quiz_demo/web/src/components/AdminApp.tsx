"use client";

import { useEffect, useState, useCallback } from "react";
import { pacificWallClock } from "@/data/schedule";
import AdminNav from "@/components/AdminNav";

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
  instructor_id: string | null;
  enrollment_open: boolean;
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

/** Human label for a section id, from the fetched (scoped) section list. */
function labelFor(sections: SectionRow[], id: string | null | undefined): string {
  if (!id) return "—";
  return sections.find((s) => s.id === id)?.label ?? id;
}

export default function AdminApp() {
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [username, setUsername] = useState("");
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
              body: JSON.stringify({ username, password }),
            });
            if (res.ok) setAuthed(true);
            else setLoginError("Incorrect username or password.");
          }}
        >
          <label htmlFor="user">Username</label>
          <input
            id="user"
            type="text"
            autoComplete="username"
            placeholder="admin, ps, or ya"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <label htmlFor="pw" style={{ marginTop: 8 }}>Admin password</label>
          <input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <p className="muted small" style={{ marginTop: 8 }}>
            Leave username blank (or use <code>admin</code>) for the super-admin.
          </p>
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
  const [sections, setSections] = useState<SectionRow[]>([]);
  const [scheduled, setScheduled] = useState<Record<string, number>>({});

  const loadSections = useCallback(async () => {
    const res = await fetch("/api/admin/sections", { cache: "no-store" });
    if (res.ok) {
      const body = (await res.json()) as { sections: SectionRow[]; scheduled: Record<string, number> };
      setSections(body.sections);
      setScheduled(body.scheduled);
    }
  }, []);
  useEffect(() => {
    loadSections();
  }, [loadSections]);

  const realSections = sections.filter((s) => s.is_real);

  return (
    <>
      <div className="card">
        <h1>Instructor admin</h1>
        <p className="muted small">
          Flip which quiz each section sees, manage the roster + codes, control enrollment, and watch
          per-quiz progress.
        </p>
        <AdminNav />
        {msg && <p className="good small">{msg}</p>}
      </div>
      <SectionSwitcher sections={realSections} scheduled={scheduled} reload={loadSections} setMsg={setMsg} />
      <EnrollmentPanel sections={realSections} reload={loadSections} setMsg={setMsg} />
      <ScheduleView sections={sections} />
      <Roster sections={realSections} setMsg={setMsg} />
      <ProgressPanel sections={realSections} />
      <DebugCodes />
    </>
  );
}

// ---------------------------------------------------------------------------
function SectionSwitcher({
  sections,
  scheduled,
  reload,
  setMsg,
}: {
  sections: SectionRow[];
  scheduled: Record<string, number>;
  reload: () => Promise<void>;
  setMsg: (s: string) => void;
}) {
  const [pending, setPending] = useState<Record<string, number>>({});

  const setQuiz = async (sectionId: string, quizNumber: number) => {
    const res = await fetch("/api/admin/sections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section_id: sectionId, quiz_number: quizNumber }),
    });
    if (res.ok) {
      setMsg(`${labelFor(sections, sectionId)} set to Quiz ${quizNumber}.`);
      await reload();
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
          {sections.map((s) => {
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
                      onChange={(e) => setPending((p) => ({ ...p, [s.id]: Number(e.target.value) }))}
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
// Per-section enrollment open/close (plan §3.1b/E3). Scoped + reversible; the
// bulk button targets 'in_scope' (the caller's own sections).
function EnrollmentPanel({
  sections,
  reload,
  setMsg,
}: {
  sections: SectionRow[];
  reload: () => Promise<void>;
  setMsg: (s: string) => void;
}) {
  const toggle = async (target: string, open: boolean, label: string) => {
    const res = await fetch("/api/admin/enrollment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target, open }),
    });
    if (res.ok) {
      setMsg(`${label} enrollment ${open ? "opened" : "closed"}.`);
      await reload();
    } else setMsg("Could not change enrollment.");
  };

  return (
    <div className="card">
      <h2>Enrollment</h2>
      <p className="muted small">
        Open = students may self-sign-up on the setup site (Phase 1). Close = roster-authoritative
        (Phase 2): new sign-ups blocked, existing students may still relink GitHub. Reversible.
      </p>
      <div className="row" style={{ marginBottom: 12 }}>
        <button className="secondary" onClick={() => toggle("in_scope", true, "All my sections")}>
          Open ALL my sections
        </button>
        <button className="secondary" onClick={() => toggle("in_scope", false, "All my sections")}>
          Close ALL my sections
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Section</th>
            <th>Enrollment</th>
            <th>Toggle</th>
          </tr>
        </thead>
        <tbody>
          {sections.map((s) => (
            <tr key={s.id}>
              <td>{s.label}</td>
              <td className={s.enrollment_open ? "good small" : "muted small"}>
                {s.enrollment_open ? "Open" : "Closed"}
              </td>
              <td>
                <button
                  className="secondary"
                  onClick={() => toggle(s.id, !s.enrollment_open, s.label)}
                >
                  {s.enrollment_open ? "Close" : "Open"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Active quiz for a section per its schedule entries: highest quiz whose
// advance_at (Pacific wall-clock) has passed; floors at 1.
function activeQuizFor(entries: ScheduleEntry[], nowPacific: string): number {
  let active = 1;
  for (const e of [...entries].sort((a, b) => a.quiz_number - b.quiz_number)) {
    if (e.advance_at <= nowPacific) active = e.quiz_number;
  }
  return active;
}

// Schedule is now READ-ONLY (plan §3.2/D6): editing happens offline via
// data/quiz_schedule.csv + the sync script. This view just renders the current
// advance schedule (composed advance_at = quiz_date @ meeting_time) per section.
function ScheduleView({ sections }: { sections: SectionRow[] }) {
  const [schedule, setSchedule] = useState<Record<string, ScheduleEntry[]> | null>(null);
  const nowPacific = pacificWallClock();

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/schedule", { cache: "no-store" });
    if (res.ok) {
      const body = (await res.json()) as { schedule: Record<string, ScheduleEntry[]> };
      setSchedule(body.schedule);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="card">
      <h2>Advance schedule (read-only)</h2>
      <p className="muted small">
        The cron auto-advances each section to the latest quiz whose date has passed (Pacific,
        DST-safe). To change dates, edit <code>data/quiz_schedule.csv</code> and run the sync script —
        there is no in-app editor. Use the Section switcher above to flip immediately.
      </p>
      {!schedule ? (
        <p className="muted small" style={{ marginTop: 12 }}>Loading schedule…</p>
      ) : Object.keys(schedule).length === 0 ? (
        <p className="muted small" style={{ marginTop: 12 }}>No schedule rows.</p>
      ) : (
        Object.entries(schedule).map(([sectionId, entries]) => {
          const active = activeQuizFor(entries, nowPacific);
          return (
            <div key={sectionId} style={{ marginTop: 16 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3 style={{ margin: 0 }}>{labelFor(sections, sectionId)}</h3>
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
                        <td className="small">{e.advance_at}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          );
        })
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function Roster({ sections, setMsg }: { sections: SectionRow[]; setMsg: (s: string) => void }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [section, setSection] = useState("");
  const [csv, setCsv] = useState("");
  const [loading, setLoading] = useState(true);

  // Default the section select to the first in-scope section once loaded.
  useEffect(() => {
    if (!section && sections.length > 0) setSection(sections[0].id);
  }, [sections, section]);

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
    if (!name.trim() || !section) return;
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

  const csvPlaceholder =
    sections.length > 0
      ? `Ada Lovelace,ada@usc.edu,${sections[0].id}\nAlan Turing,alan@usc.edu,${sections[sections.length - 1].id}`
      : "Ada Lovelace,ada@usc.edu,<section_id>";

  return (
    <div className="card">
      <h2>Roster &amp; codes</h2>
      <div className="row">
        <input type="text" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input type="email" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
        <select value={section} onChange={(e) => setSection(e.target.value)}>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <button onClick={addOne}>Add + mint code</button>
      </div>

      <div style={{ marginTop: 16 }}>
        <label htmlFor="csv">Bulk import (CSV: name,email,section)</label>
        <textarea
          id="csv"
          value={csv}
          placeholder={csvPlaceholder}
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
                <td className="small">{labelFor(sections, s.section_id)}</td>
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
// Per-row access code: revealed/copied on demand.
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
function ProgressPanel({ sections }: { sections: SectionRow[] }) {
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
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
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
                <td className="small">{labelFor(sections, r.section_id)}</td>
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
