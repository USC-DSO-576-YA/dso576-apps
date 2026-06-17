"use client";

import { useEffect, useState } from "react";

interface Student {
  id: string;
  name: string;
  email: string;
}
interface ProgressRow {
  student_id: string;
  name: string;
  email: string;
  code: string;
  answered: number;
  required_count: number;
  is_submitted: boolean;
}

export default function AdminApp() {
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  // Detect an existing admin cookie by probing a protected endpoint.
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
          <input
            id="pw"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {loginError && (
            <p className="error small" style={{ marginTop: 8 }}>
              {loginError}
            </p>
          )}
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
  const [moduleSlug, setModuleSlug] = useState("");
  const [students, setStudents] = useState<Student[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [codes, setCodes] = useState<{ student_id: string; code: string }[]>([]);
  const [progress, setProgress] = useState<ProgressRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [rosterLoading, setRosterLoading] = useState(true);

  const refreshProgress = async (slug: string) => {
    if (!slug) return;
    const res = await fetch(
      `/api/admin/progress?module=${encodeURIComponent(slug)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const body = (await res.json()) as { rows: ProgressRow[] };
      setProgress(body.rows);
    }
  };

  // Merge a student into the selectable list without dropping just-added ones.
  const mergeStudents = (incoming: Student[]) =>
    setStudents((prev) => {
      const byId = new Map(prev.map((s) => [s.id, s]));
      for (const s of incoming) byId.set(s.id, s);
      return Array.from(byId.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      );
    });

  useEffect(() => {
    refreshProgress(moduleSlug);
    // Load the full roster so existing students (not just ones added this
    // session) can be given codes.
    (async () => {
      setRosterLoading(true);
      const res = await fetch("/api/admin/students", { cache: "no-store" });
      if (res.ok) {
        const body = (await res.json()) as { students: Student[] };
        mergeStudents(body.students);
      }
      setRosterLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div className="card">
        <h1>Instructor admin</h1>
        <p className="muted small">
          Quick edits and monitoring. The seed scripts handle bulk loading; this
          page mirrors them.
        </p>
        <label htmlFor="mod">Module (slug)</label>
        <div className="row">
          <input
            id="mod"
            type="text"
            style={{ width: 200 }}
            value={moduleSlug}
            placeholder="e.g. week1, vibe-coding"
            onChange={(e) => setModuleSlug(e.target.value.trim())}
          />
          <button className="secondary" onClick={() => refreshProgress(moduleSlug)}>
            Refresh completion
          </button>
        </div>
        {msg && <p className="good small" style={{ marginTop: 8 }}>{msg}</p>}
      </div>

      <div className="card">
        <h2>Add student</h2>
        <div className="row">
          <input
            type="text"
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button
            onClick={async () => {
              if (!name.trim() || !email.trim()) return;
              const res = await fetch("/api/admin/students", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, email }),
              });
              if (res.ok) {
                const body = (await res.json()) as { student: Student };
                mergeStudents([body.student]);
                setName("");
                setEmail("");
                setMsg(`Added ${body.student.name}.`);
              } else {
                setMsg("Could not add student.");
              }
            }}
          >
            Add
          </button>
        </div>

        {rosterLoading ? (
          <p className="muted small" style={{ marginTop: 16 }}>
            Loading the student roster…
          </p>
        ) : students.length === 0 ? (
          <p className="muted small" style={{ marginTop: 16 }}>
            No students yet. Add one above (or run the seed script) to generate
            codes.
          </p>
        ) : (
          <div style={{ marginTop: 16 }}>
            <h2>Generate codes for {moduleSlug}</h2>
            <table>
              <thead>
                <tr>
                  <th></th>
                  <th>Name</th>
                  <th>Email</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={!!selected[s.id]}
                        onChange={(e) =>
                          setSelected((sel) => ({ ...sel, [s.id]: e.target.checked }))
                        }
                      />
                    </td>
                    <td>{s.name}</td>
                    <td>{s.email}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginTop: 12 }}>
              <button
                onClick={async () => {
                  const ids = students.map((s) => s.id).filter((id) => selected[id]);
                  if (ids.length === 0) return;
                  const res = await fetch("/api/admin/codes", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ module: moduleSlug, student_ids: ids }),
                  });
                  if (res.ok) {
                    const body = (await res.json()) as {
                      codes: { student_id: string; code: string }[];
                    };
                    setCodes(body.codes);
                    refreshProgress(moduleSlug);
                  } else {
                    setMsg("Could not generate codes.");
                  }
                }}
              >
                Generate codes
              </button>
            </div>
            {codes.length > 0 && (
              <table style={{ marginTop: 12 }}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Code</th>
                  </tr>
                </thead>
                <tbody>
                  {codes.map((c) => {
                    const s = students.find((x) => x.id === c.student_id);
                    return (
                      <tr key={c.student_id}>
                        <td>{s?.name ?? c.student_id}</td>
                        <td>
                          <code>{c.code}</code>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Completion — {moduleSlug}</h2>
        {progress.length === 0 ? (
          <p className="muted">No students with codes for this module yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Code</th>
                <th>Answered</th>
                <th>Submitted</th>
              </tr>
            </thead>
            <tbody>
              {progress.map((r) => (
                <tr key={r.student_id}>
                  <td>{r.name}</td>
                  <td className="small muted">{r.email}</td>
                  <td>
                    <code>{r.code}</code>
                  </td>
                  <td>
                    {r.answered} / {r.required_count}
                  </td>
                  <td>{r.is_submitted ? "✅" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
