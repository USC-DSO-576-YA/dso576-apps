"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminNav } from "@/components/AdminNav";

// Professor admin for the setup site: the unified roster (name / email / section
// / access code / GitHub + repo state) plus a cross-app PARTICIPATION SUMMARY
// (current quiz + committed count; latest in-class question + submitted). Inline
// edit for name / email / GitHub; mint access codes; CSV export; cross-app admin
// nav + logout. Self-gates: if /api/admin/roster returns 401, shows the login.

interface RosterRow {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  section_label: string | null;
  instructor_id: string | null;
  instructor_name: string | null;
  on_roster: boolean;
  created_at: string | null;
  code: string | null;
  github_username: string | null;
  repo_status: string | null;
  repo_url: string | null;
  repo_full_name: string | null;
  repo_org: string | null;
  current_quiz_number: number | null;
  quiz_committed: number | null;
  quiz_last_activity: string | null;
  inclass_question: string | null;
  inclass_submitted: boolean;
  inclass_last_activity: string | null;
  last_active: string | null;
}

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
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

export function AdminApp() {
  const [authed, setAuthed] = useState<boolean | null>(null); // null = unknown
  const [rows, setRows] = useState<RosterRow[]>([]);
  const [scope, setScope] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sectionFilter, setSectionFilter] = useState<string>("all");

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/roster", { cache: "no-store" });
      if (res.status === 401) {
        setAuthed(false);
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "load_failed");
      setRows(data.rows as RosterRow[]);
      setScope(data.scope as string);
      setAuthed(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "load_failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sections = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) {
      if (r.section_id) seen.set(r.section_id, r.section_label ?? r.section_id);
    }
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const visible = useMemo(
    () => (sectionFilter === "all" ? rows : rows.filter((r) => r.section_id === sectionFilter)),
    [rows, sectionFilter]
  );

  if (authed === null) return <p className="note">Loading…</p>;
  if (authed === false) return <AdminLogin onSuccess={load} />;

  return (
    <div className="admin">
      <div className="admin-toolbar">
        <div className="admin-toolbar-left">
          <label className="admin-filter">
            Section{" "}
            <select value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)}>
              <option value="all">All ({rows.length})</option>
              {sections.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <span className="admin-scope">
            scope: <strong>{scope}</strong>
          </span>
        </div>
        <div className="admin-toolbar-right">
          <a className="btn" href="/api/admin/roster/export">
            Export CSV
          </a>
          <button className="btn" onClick={() => void load()} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <AdminNav />
        </div>
      </div>

      {err && <p className="account-err">Error: {err}</p>}

      <div className="admin-tablewrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Section</th>
              <th>Access code</th>
              <th>GitHub</th>
              <th>Repo</th>
              <th>Quiz</th>
              <th>In-class</th>
              <th>Last active</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <StudentRow key={r.id} row={r} onChanged={load} />
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={10} className="note">
                  No students{sectionFilter !== "all" ? " in this section" : ""}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StudentRow({ row, onChanged }: { row: RosterRow; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(row.name);
  const [email, setEmail] = useState(row.email ?? "");
  const [github, setGithub] = useState(row.github_username ?? "");
  const [busy, setBusy] = useState(false);
  const [rowErr, setRowErr] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setRowErr(null);
    try {
      const res = await fetch("/api/admin/student", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, name, email, github_username: github }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "save_failed");
      setEditing(false);
      await onChanged();
    } catch (e) {
      setRowErr(e instanceof Error ? e.message : "save_failed");
    } finally {
      setBusy(false);
    }
  };

  const mintCode = async () => {
    setBusy(true);
    setRowErr(null);
    try {
      const res = await fetch("/api/admin/ensure-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "mint_failed");
      await onChanged();
    } catch (e) {
      setRowErr(e instanceof Error ? e.message : "mint_failed");
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <tr className="admin-editing">
        <td>
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="name" />
        </td>
        <td>
          <input value={email} onChange={(e) => setEmail(e.target.value)} aria-label="email" />
        </td>
        <td>{row.section_label ?? "—"}</td>
        <td>{row.code ?? "—"}</td>
        <td>
          <input value={github} onChange={(e) => setGithub(e.target.value)} aria-label="github" />
        </td>
        <td colSpan={4}>
          {rowErr && <span className="admin-rowerr">{rowErr === "github_taken" ? "GitHub already linked to another student" : rowErr}</span>}
        </td>
        <td className="admin-actions">
          <button className="btn btn-primary" onClick={save} disabled={busy}>
            {busy ? "…" : "Save"}
          </button>
          <button className="btn" onClick={() => setEditing(false)} disabled={busy}>
            Cancel
          </button>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td>
        {row.name}
        {!row.on_roster && <span className="admin-flag" title="not on the imported roster">off-roster</span>}
      </td>
      <td>{row.email ?? "—"}</td>
      <td>
        {row.section_label ?? "—"}
        {row.instructor_name && <span className="admin-sub"> · {row.instructor_name}</span>}
      </td>
      <td>
        {row.code ? (
          <code>{row.code}</code>
        ) : (
          <button className="linklike" onClick={mintCode} disabled={busy}>
            {busy ? "…" : "Mint code"}
          </button>
        )}
      </td>
      <td>
        {row.github_username ? (
          <a href={`https://github.com/${row.github_username}`} target="_blank" rel="noreferrer">
            {row.github_username}
          </a>
        ) : (
          "—"
        )}
      </td>
      <td>
        {row.repo_url ? (
          <a href={row.repo_url} target="_blank" rel="noreferrer" title={row.repo_full_name ?? ""}>
            {row.repo_status ?? "repo"}
          </a>
        ) : (
          <span className="admin-sub">{row.repo_status ?? "—"}</span>
        )}
      </td>
      <td>
        {row.current_quiz_number != null ? (
          <span title={`last quiz activity: ${fmtTime(row.quiz_last_activity)}`}>
            Q{row.current_quiz_number}
            <span className="admin-sub"> · {row.quiz_committed ?? 0} done</span>
          </span>
        ) : (
          "—"
        )}
      </td>
      <td>
        {row.inclass_question ? (
          <span title={`last in-class activity: ${fmtTime(row.inclass_last_activity)}`}>
            {row.inclass_submitted ? "✓ " : "… "}
            {row.inclass_question}
          </span>
        ) : (
          "—"
        )}
      </td>
      <td>{fmtTime(row.last_active)}</td>
      <td className="admin-actions">
        {rowErr && <span className="admin-rowerr">{rowErr}</span>}
        <button className="btn" onClick={() => setEditing(true)}>
          Edit
        </button>
      </td>
    </tr>
  );
}

function AdminLogin({ onSuccess }: { onSuccess: () => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "invalid_password");
      await onSuccess();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "invalid_password");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="admin-login" onSubmit={submit}>
      <h2>Admin sign-in</h2>
      <p className="note">
        Same login as the other course apps. Leave username blank (or use <code>admin</code>) for
        the super-admin; use <code>ya</code> / <code>ps</code> for a per-instructor view.
      </p>
      <label>
        Username
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="admin" autoComplete="username" />
      </label>
      <label>
        Password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
      </label>
      {err && <p className="account-err">{err === "invalid_password" ? "Wrong username or password." : err}</p>}
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
