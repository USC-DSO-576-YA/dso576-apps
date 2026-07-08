"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

// The admin Roster tab (plan §6 "Roster upkeep" + the participation
// decision): per-section, scope-filtered table with TWO plain sortable
// participation columns (In-class rate · current-quiz committed — NO
// composite score), latest check-in dot (🔴 struggling sorts to top),
// masked access codes with Reveal/Copy/Re-mint, inline edit (GitHub username
// changes live HERE and only here — admin-only), add student (+ code),
// per-section re-runnable CSV import with a report, CSV export, filter
// chips, and the per-section ENROLLMENT LOCK toggle (phase 1 ↔ phase 2).
// Row names link to the office-hours dossier (/admin/student/[id]).

interface SectionInfo {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
  enrollment_open: boolean;
  current_quiz: number | null;
}

interface RosterRow {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  section_label: string | null;
  instructor_name: string | null;
  github_username: string | null;
  on_roster: boolean;
  created_at: string | null;
  has_code: boolean;
  repo_status: string | null;
  repo_url: string | null;
  repo_error: string | null;
  checkin: { status: string; message: string | null; created_at: string } | null;
  in_class: { submitted: number; held: number; rate: number | null };
  quiz: { quiz_number: number | null; committed: number; required: number | null };
}

interface ImportReport {
  added: number;
  updated: number;
  flagged_absent: number;
  codes_minted: number;
  skipped: { line: number; reason: string }[];
}

const MASK = "••••••••";

type SortKey = "name" | "checkin" | "inclass" | "quiz";

const CHIP_DEFS: { id: string; label: string; test: (r: RosterRow) => boolean }[] = [
  { id: "missing_repo", label: "Missing repo", test: (r) => r.repo_status !== "invited" },
  { id: "missing_github", label: "Missing GitHub", test: (r) => !r.github_username },
  { id: "off_roster", label: "Off-roster", test: (r) => !r.on_roster },
  { id: "no_code", label: "No code", test: (r) => !r.has_code },
  {
    id: "low_participation",
    label: "Low participation",
    // Below half the in-class sessions, or nothing committed on an active quiz.
    test: (r) =>
      (r.in_class.rate !== null && r.in_class.rate < 0.5) ||
      (r.quiz.quiz_number !== null && r.quiz.committed === 0),
  },
  { id: "struggling", label: "Struggling", test: (r) => r.checkin?.status === "struggling" },
];

function checkinRank(r: RosterRow): number {
  switch (r.checkin?.status) {
    case "struggling":
      return 0;
    case "getting_by":
      return 1;
    case "going_well":
      return 2;
    default:
      return 3;
  }
}

function checkinDot(status: string | undefined): { glyph: string; cls: string; label: string } {
  switch (status) {
    case "struggling":
      return { glyph: "●", cls: "dot-struggling", label: "struggling" };
    case "getting_by":
      return { glyph: "●", cls: "dot-getting-by", label: "getting by" };
    case "going_well":
      return { glyph: "●", cls: "dot-going-well", label: "going well" };
    default:
      return { glyph: "○", cls: "dot-none", label: "no check-in yet" };
  }
}

function fmtAge(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${Math.max(mins, 0)}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function fmtRate(r: RosterRow): string {
  if (r.in_class.rate === null) return "—";
  return `${Math.round(r.in_class.rate * 100)}%`;
}

export default function RosterTab({ scope }: { scope: string }) {
  const [rows, setRows] = useState<RosterRow[]>([]);
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [sectionFilter, setSectionFilter] = useState("all");
  const [chips, setChips] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/roster", { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        rows?: RosterRow[];
        sections?: SectionInfo[];
        error?: string;
      } | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "load_failed");
      setRows(body.rows ?? []);
      setSections(body.sections ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "load_failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleChip = (id: string) =>
    setChips((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const clickSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((a) => !a);
    else {
      setSortKey(key);
      setSortAsc(true); // checkin asc = struggling first; inclass/quiz asc = least first
    }
  };

  const visible = useMemo(() => {
    let out = rows;
    if (sectionFilter !== "all") out = out.filter((r) => r.section_id === sectionFilter);
    for (const chip of CHIP_DEFS) {
      if (chips.has(chip.id)) out = out.filter(chip.test);
    }
    const dir = sortAsc ? 1 : -1;
    const sorted = [...out];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case "checkin": {
          const d = checkinRank(a) - checkinRank(b);
          if (d !== 0) return d * dir;
          // Same status: newest check-in first.
          return (b.checkin?.created_at ?? "").localeCompare(a.checkin?.created_at ?? "");
        }
        case "inclass": {
          const ar = a.in_class.rate;
          const br = b.in_class.rate;
          if (ar === null && br === null) return a.name.localeCompare(b.name);
          if (ar === null) return 1; // no-rate rows sink regardless of direction
          if (br === null) return -1;
          return (ar - br) * dir;
        }
        case "quiz":
          return (a.quiz.committed - b.quiz.committed) * dir;
        default:
          return a.name.localeCompare(b.name) * dir;
      }
    });
    return sorted;
  }, [rows, sectionFilter, chips, sortKey, sortAsc]);

  const arrow = (key: SortKey) => (sortKey === key ? (sortAsc ? " ▲" : " ▼") : "");

  const exportHref =
    sectionFilter === "all"
      ? "/api/admin/roster/export"
      : `/api/admin/roster/export?section=${encodeURIComponent(sectionFilter)}`;

  if (loading && rows.length === 0) {
    return (
      <p className="muted" role="status">
        Loading roster…
      </p>
    );
  }

  return (
    <div className="admin-roster">
      <div className="card admin-spread">
        <h2>Roster</h2>
        <div className="admin-row">
          <label className="admin-inline-label">
            Section{" "}
            <select value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)}>
              <option value="all">All ({rows.length})</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn-small" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? "Close add" : "Add student"}
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => setShowImport((v) => !v)}
          >
            {showImport ? "Close import" : "Import CSV"}
          </button>
          <a className="btn btn-small" href={exportHref}>
            Export CSV
          </a>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {err && <p className="admin-error">Error: {err}</p>}
      {notice && (
        <p className="admin-notice" role="status">
          {notice}
        </p>
      )}

      <EnrollmentPanel sections={sections} onChanged={load} setNotice={setNotice} />

      {showAdd && (
        <AddStudentCard
          sections={sections}
          onDone={async (msg) => {
            setNotice(msg);
            await load();
          }}
        />
      )}
      {showImport && (
        <ImportCard
          sections={sections}
          onImported={async (msg) => {
            setNotice(msg);
            await load();
          }}
        />
      )}

      <div className="admin-chips" role="group" aria-label="Roster filters">
        {CHIP_DEFS.map((chip) => {
          const n = rows.filter(chip.test).length;
          return (
            <button
              key={chip.id}
              type="button"
              className={chips.has(chip.id) ? "admin-chip active" : "admin-chip"}
              aria-pressed={chips.has(chip.id)}
              onClick={() => toggleChip(chip.id)}
            >
              {chip.label} <span className="admin-chip-count">{n}</span>
            </button>
          );
        })}
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table admin-roster-table">
          <thead>
            <tr>
              <th>
                <button type="button" className="admin-sort" onClick={() => clickSort("name")}>
                  Name{arrow("name")}
                </button>
              </th>
              <th>Email</th>
              <th>GitHub</th>
              <th>Section</th>
              <th>Access code</th>
              <th>
                <button
                  type="button"
                  className="admin-sort"
                  onClick={() => clickSort("checkin")}
                  title="Latest check-in — click to sort struggling to the top"
                >
                  Check-in{arrow("checkin")}
                </button>
              </th>
              <th>
                <button
                  type="button"
                  className="admin-sort"
                  onClick={() => clickSort("inclass")}
                  title="In-class submissions ÷ sessions held for their section (whole term)"
                >
                  In-class{arrow("inclass")}
                </button>
              </th>
              <th>
                <button
                  type="button"
                  className="admin-sort"
                  onClick={() => clickSort("quiz")}
                  title="Committed items on the section's current quiz"
                >
                  Quiz{arrow("quiz")}
                </button>
              </th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <StudentRow
                key={r.id}
                row={r}
                scope={scope}
                sections={sections}
                onChanged={load}
              />
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={9} className="muted">
                  No students match{chips.size > 0 ? " the active filters" : ""}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted small admin-formula-note">
        In-class = submissions ÷ sessions held for the student&apos;s section (whole term; “—”
        until a section has held a session). Quiz = committed items on that section&apos;s
        current quiz. Two plain columns by design — no composite score.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Enrollment lock toggle (phase 1 ↔ phase 2), per section.
// ---------------------------------------------------------------------------

function EnrollmentPanel({
  sections,
  onChanged,
  setNotice,
}: {
  sections: SectionInfo[];
  onChanged: () => Promise<void>;
  setNotice: (s: string | null) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const toggle = async (s: SectionInfo) => {
    const locking = s.enrollment_open;
    if (
      locking &&
      !window.confirm(
        `Lock enrollment for ${s.label}? Self-signup and email+GitHub sign-in stop working for this section — students use their access code only.`
      )
    ) {
      return;
    }
    setBusyId(s.id);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/enrollment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section_id: s.id, enrollment_open: !s.enrollment_open }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "toggle_failed");
      setNotice(
        !s.enrollment_open
          ? `${s.label}: enrollment re-opened (phase 1).`
          : `${s.label}: roster locked (phase 2).`
      );
      await onChanged();
    } catch (e) {
      setNotice(`Could not toggle ${s.label}: ${e instanceof Error ? e.message : "error"}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="card admin-enrollment">
      <h3>Enrollment lock</h3>
      <p className="muted small">
        <strong>Phase 1 (open):</strong> students self-sign-up and can recover a lost code with
        USC email + GitHub. <strong>Phase 2 (locked):</strong> the roster is final — no
        self-signup, email+GitHub sign-in answers “Rosters are final”, access codes only (email
        them via the CSV export). You can always Reveal / Re-mint codes here either way.
      </p>
      <ul className="admin-enrollment-list">
        {sections.map((s) => (
          <li key={s.id}>
            <span className="admin-enrollment-label">{s.label}</span>
            <span
              className={
                s.enrollment_open ? "admin-pill enroll-open" : "admin-pill enroll-locked"
              }
            >
              {s.enrollment_open ? "Open — phase 1" : "Locked — phase 2"}
            </span>
            <button
              type="button"
              className="btn btn-small"
              disabled={busyId === s.id}
              onClick={() => void toggle(s)}
            >
              {busyId === s.id ? "…" : s.enrollment_open ? "Lock roster" : "Re-open"}
            </button>
          </li>
        ))}
        {sections.length === 0 && <li className="muted">No sections in scope.</li>}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add one student (+ minted code shown once).
// ---------------------------------------------------------------------------

function AddStudentCard({
  sections,
  onDone,
}: {
  sections: SectionInfo[];
  onDone: (msg: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [github, setGithub] = useState("");
  const [section, setSection] = useState(sections[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!section && sections.length > 0) setSection(sections[0].id);
  }, [sections, section]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/roster/student", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email: email.trim() || null,
          section_id: section,
          github_username: github.trim() || null,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "add_failed");
      setName("");
      setEmail("");
      setGithub("");
      await onDone(`Added ${name.trim()} — access code ${body.code} (copy it now; it shows masked from here on).`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "add_failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card admin-addcard" onSubmit={submit}>
      <h3>Add student</h3>
      <div className="admin-row">
        <input
          type="text"
          placeholder="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          aria-label="name"
        />
        <input
          type="email"
          placeholder="Email (optional)"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="email"
        />
        <input
          type="text"
          placeholder="GitHub (optional)"
          value={github}
          onChange={(e) => setGithub(e.target.value)}
          aria-label="github username"
        />
        <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="section">
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy || !section}>
          {busy ? "Adding…" : "Add + mint code"}
        </button>
      </div>
      {err && <p className="admin-error">{errorText(err)}</p>}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Per-section CSV import (re-runnable; import_roster.py semantics).
// ---------------------------------------------------------------------------

function ImportCard({
  sections,
  onImported,
}: {
  sections: SectionInfo[];
  onImported: (msg: string) => Promise<void>;
}) {
  const [section, setSection] = useState(sections[0]?.id ?? "");
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);

  useEffect(() => {
    if (!section && sections.length > 0) setSection(sections[0].id);
  }, [sections, section]);

  const run = async () => {
    if (!csv.trim() || !section) return;
    setBusy(true);
    setErr(null);
    setReport(null);
    try {
      const res = await fetch("/api/admin/roster/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section_id: section, csv }),
      });
      const body = (await res.json().catch(() => null)) as
        | ({ ok?: boolean; error?: string } & ImportReport)
        | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "import_failed");
      setReport(body);
      await onImported(
        `Import into ${section}: ${body.added} added · ${body.updated} updated · ${body.flagged_absent} flagged off-roster · ${body.skipped.length} skipped.`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "import_failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card admin-importcard">
      <h3>Import roster CSV (per section, re-runnable)</h3>
      <p className="muted small">
        Header row required — an <code>email</code> column plus <code>name</code> (or first/last),
        optional <code>github</code>. Matches existing students by email (updates name + section,
        re-marks on-roster), adds the rest with a fresh access code, and flags this
        section&apos;s students who are <em>absent from the file</em> as off-roster. Never
        deletes; other sections are untouched. Safe to re-run.
      </p>
      <div className="admin-row">
        <label className="admin-inline-label">
          Into section{" "}
          <select value={section} onChange={(e) => setSection(e.target.value)}>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <textarea
        value={csv}
        onChange={(e) => setCsv(e.target.value)}
        placeholder={"name,email\nAda Lovelace,ada@usc.edu"}
        rows={6}
        aria-label="roster csv"
      />
      <div className="admin-row">
        <button
          type="button"
          className="btn btn-primary btn-small"
          onClick={() => void run()}
          disabled={busy || !csv.trim()}
        >
          {busy ? "Importing…" : "Import"}
        </button>
      </div>
      {err && <p className="admin-error">{errorText(err)}</p>}
      {report && (
        <div className="admin-report">
          <h3>Report</h3>
          <p>
            {report.added} added · {report.updated} updated · {report.flagged_absent} flagged
            off-roster · {report.codes_minted} code(s) minted · {report.skipped.length} skipped
          </p>
          {report.skipped.length > 0 && (
            <ul className="small muted">
              {report.skipped.map((s, i) => (
                <li key={i}>
                  row {s.line}: {s.reason.replace(/_/g, " ")}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// One roster row: view + inline edit + code cell.
// ---------------------------------------------------------------------------

function errorText(code: string): string {
  switch (code) {
    case "bad_github":
      return "Enter just the GitHub username, e.g. octocat (letters/digits/single hyphens) — not an email or URL.";
    case "github_taken":
      return "That GitHub account is already linked to another student.";
    case "email_exists":
      return "That email already belongs to another student.";
    case "bad_email":
      return "That email doesn't look right.";
    case "bad_name":
      return "Name must be 2–80 characters.";
    case "forbidden":
      return "Not in your scope.";
    default:
      return code;
  }
}

// Shown inline (NOT window.confirm) before a section move is saved — the move
// has real side effects the admin must acknowledge. Exported for tests.
export const SECTION_MOVE_WARNING =
  "Moving sections: participation is recomputed against the new section's sessions; " +
  "their current quiz follows the new section's schedule; any provisioned repo stays " +
  "in the old org — re-provision if the sections belong to different instructors.";

function StudentRow({
  row,
  scope,
  sections,
  onChanged,
}: {
  row: RosterRow;
  scope: string;
  sections: SectionInfo[];
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(row.name);
  const [email, setEmail] = useState(row.email ?? "");
  const [github, setGithub] = useState(row.github_username ?? "");
  const [section, setSection] = useState(row.section_id ?? "");
  const [busy, setBusy] = useState(false);
  const [rowErr, setRowErr] = useState<string | null>(null);
  const [confirmingMove, setConfirmingMove] = useState(false);

  const canMoveSection = scope === "all";
  const movingSection = canMoveSection && Boolean(section) && section !== row.section_id;

  const save = async () => {
    // A section move needs an explicit inline confirmation first: the first
    // Save click arms it (shows the side effects), the second one saves.
    if (movingSection && !confirmingMove) {
      setConfirmingMove(true);
      return;
    }
    setBusy(true);
    setRowErr(null);
    try {
      const patch: Record<string, unknown> = {
        id: row.id,
        name,
        email: email.trim() || null,
        github_username: github.trim() || null,
      };
      if (movingSection) patch.section_id = section;
      const res = await fetch("/api/admin/roster/student", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "save_failed");
      setEditing(false);
      setConfirmingMove(false);
      await onChanged();
    } catch (e) {
      setRowErr(e instanceof Error ? e.message : "save_failed");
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
        <td>
          <input
            value={github}
            onChange={(e) => setGithub(e.target.value)}
            aria-label="github username"
            placeholder="github"
          />
        </td>
        <td>
          {canMoveSection ? (
            <select
              value={section}
              onChange={(e) => {
                setSection(e.target.value);
                setConfirmingMove(false); // a different target re-arms the confirm
              }}
              aria-label="section"
            >
              {!row.section_id && <option value="">(none)</option>}
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="small">{row.section_label ?? "—"}</span>
          )}
        </td>
        <td colSpan={4}>
          {rowErr && <span className="admin-error small">{errorText(rowErr)}</span>}
          {confirmingMove && !rowErr && (
            <span className="admin-error small" role="alert">
              {SECTION_MOVE_WARNING}
            </span>
          )}
        </td>
        <td className="admin-actions">
          <button type="button" className="btn btn-primary btn-small" onClick={save} disabled={busy}>
            {busy ? "…" : confirmingMove ? "Confirm move & save" : "Save"}
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              setEditing(false);
              setConfirmingMove(false);
            }}
            disabled={busy}
          >
            Cancel
          </button>
        </td>
      </tr>
    );
  }

  const dot = checkinDot(row.checkin?.status);
  return (
    <tr className={row.checkin?.status === "struggling" ? "admin-row-struggling" : undefined}>
      <td>
        <a href={`/admin/student/${row.id}`} className="admin-student-link">
          {row.name}
        </a>
        {!row.on_roster && (
          <span className="admin-flag" title="in the DB but absent from the imported roster">
            off-roster
          </span>
        )}
      </td>
      <td className="small">{row.email ?? "—"}</td>
      <td className="small">
        {row.github_username ? (
          <a href={`https://github.com/${row.github_username}`} target="_blank" rel="noreferrer">
            {row.github_username}
          </a>
        ) : (
          "—"
        )}
        {row.repo_url ? (
          <a
            className="admin-repo-ok"
            href={row.repo_url}
            target="_blank"
            rel="noreferrer"
            title={`onboarding repo: ${row.repo_status ?? ""}`}
          >
            {" "}
            ⎇
          </a>
        ) : row.repo_status === "error" ? (
          <span
            className="admin-repo-bad"
            title={`repo provisioning error: ${row.repo_error ?? "see the provision report"}`}
          >
            {" "}
            ⚠
          </span>
        ) : null}
      </td>
      <td className="small">{row.section_label ?? "—"}</td>
      <td>
        <CodeCell studentId={row.id} hasCode={row.has_code} />
      </td>
      <td className="small">
        <span className={`admin-dot ${dot.cls}`} title={dot.label} aria-label={dot.label}>
          {dot.glyph}
        </span>{" "}
        {row.checkin ? fmtAge(row.checkin.created_at) : "—"}
      </td>
      <td className="small" title={`${row.in_class.submitted} of ${row.in_class.held} sessions`}>
        {fmtRate(row)}
        <span className="muted"> ({row.in_class.submitted}/{row.in_class.held})</span>
      </td>
      <td className="small">
        {row.quiz.quiz_number === null ? (
          "—"
        ) : (
          <span title={`Quiz ${row.quiz.quiz_number}`}>
            {row.quiz.committed}
            {row.quiz.required !== null ? ` / ${row.quiz.required}` : ""}
          </span>
        )}
      </td>
      <td className="admin-actions">
        <button type="button" className="btn btn-small" onClick={() => setEditing(true)}>
          Edit
        </button>
      </td>
    </tr>
  );
}

function CodeCell({ studentId, hasCode }: { studentId: string; hasCode: boolean }) {
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState(false);

  const call = async (path: "reveal" | "remint") => {
    if (
      path === "remint" &&
      !window.confirm(
        "Re-mint this student's access code? The old code (and any signed-in session using it) stops working immediately."
      )
    ) {
      return;
    }
    setBusy(true);
    setErr(false);
    try {
      const res = await fetch(`/api/admin/roster/code/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_id: studentId }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
      if (!res.ok || !body?.ok || !body.code) throw new Error("failed");
      setCode(body.code);
    } catch {
      setErr(true);
    } finally {
      setBusy(false);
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

  return (
    <span className="admin-codecell">
      <code>{code ?? (hasCode ? MASK : "—")}</code>
      {code ? (
        <>
          <button type="button" className="btn btn-small" onClick={copy}>
            {copied ? "Copied ✓" : "Copy"}
          </button>
          <button type="button" className="btn btn-small" onClick={() => setCode(null)}>
            Hide
          </button>
        </>
      ) : (
        <button
          type="button"
          className="btn btn-small"
          onClick={() => void call("reveal")}
          disabled={busy}
        >
          {busy ? "…" : err ? "Retry" : hasCode ? "Reveal" : "Mint"}
        </button>
      )}
      <button
        type="button"
        className="btn btn-small admin-remint"
        onClick={() => void call("remint")}
        disabled={busy}
        title="Replace with a fresh code (old one stops working)"
      >
        Re-mint
      </button>
    </span>
  );
}
