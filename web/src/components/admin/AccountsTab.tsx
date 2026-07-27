"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import EnrollmentPanel from "./accounts/EnrollmentPanel";
import AddAccountCard from "./accounts/AddAccountCard";
import ImportCard from "./accounts/ImportCard";
import AccountRow from "./accounts/AccountRow";
import { CHIP_DEFS, atRiskSignals, checkinRank, isAtRisk } from "./accounts/helpers";
import type { RosterRow, SectionInfo } from "./accounts/types";

// Re-exported so the professor-facing contract test (AccountsTab.test.ts) keeps
// pinning the warning at the tab's public surface.
export { SECTION_MOVE_WARNING } from "./accounts/AccountRow";

// The admin Roster tab (plan §6 "Roster upkeep" + the participation
// decision): per-section, scope-filtered table with TWO plain sortable
// participation columns (In-class rate · current-quiz committed — NO
// composite score), latest check-in dot (🔴 struggling sorts to top),
// masked access codes with Reveal/Copy/Re-mint, inline edit (GitHub username
// changes live HERE and only here — admin-only), add student (+ code),
// per-section re-runnable CSV import with a report, CSV export, filter
// chips, and the per-section ENROLLMENT LOCK toggle (phase 1 ↔ phase 2).
// Row names link to the office-hours dossier (/admin/account/[id]).
// The pieces live in ./roster/ (panels, row, code cell, helpers, types).

// "signals" = most at-risk signals first; not a column header — it's the
// default sort while the At-risk filter is active (a column click overrides).
type SortKey = "name" | "checkin" | "inclass" | "quiz" | "signals";

export default function AccountsTab({ scope }: { scope: string }) {
  const [rows, setRows] = useState<RosterRow[]>([]);
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [sectionFilter, setSectionFilter] = useState("all");
  const [chips, setChips] = useState<Set<string>>(new Set());
  const [atRisk, setAtRisk] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/accounts", { cache: "no-store" });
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

  // Turning At-risk ON defaults the sort to most-signals-first (triage order);
  // turning it OFF restores the name sort unless the user picked a column.
  const toggleAtRisk = () =>
    setAtRisk((v) => {
      const next = !v;
      if (next) {
        setSortKey("signals");
        setSortAsc(true);
      } else if (sortKey === "signals") {
        setSortKey("name");
        setSortAsc(true);
      }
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
    if (atRisk) out = out.filter(isAtRisk);
    const dir = sortAsc ? 1 : -1;
    const sorted = [...out];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case "signals": {
          // Most concerning signals first; ties alphabetical.
          const d = atRiskSignals(b).length - atRiskSignals(a).length;
          if (d !== 0) return d * dir;
          return a.name.localeCompare(b.name);
        }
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
  }, [rows, sectionFilter, chips, atRisk, sortKey, sortAsc]);

  const arrow = (key: SortKey) => (sortKey === key ? (sortAsc ? " ▲" : " ▼") : "");

  const exportHref =
    sectionFilter === "all"
      ? "/api/admin/accounts/export"
      : `/api/admin/accounts/export?section=${encodeURIComponent(sectionFilter)}`;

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
        <AddAccountCard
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
        <button
          type="button"
          className={atRisk ? "admin-chip active" : "admin-chip"}
          aria-pressed={atRisk}
          onClick={toggleAtRisk}
          title="Any concerning signal — struggling check-in, low participation, missing repo / GitHub / code. Sorted most signals first; the row's chips and columns show why."
        >
          At risk <span className="admin-chip-count">{rows.filter(isAtRisk).length}</span>
        </button>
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
              <AccountRow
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
                  No students match{chips.size > 0 || atRisk ? " the active filters" : ""}.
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
