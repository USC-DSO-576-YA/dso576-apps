"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AddAccountCard from "./accounts/AddAccountCard";
import AccountRow from "./accounts/AccountRow";
import { CHIP_DEFS, atRiskSignals, checkinRank, isAtRisk } from "./accounts/helpers";
import type { RosterRow, SectionInfo } from "./accounts/types";

// Re-exported so the professor-facing contract test keeps pinning the warning
// at the tab's public surface.
export { SECTION_MOVE_WARNING } from "./accounts/AccountRow";

// The admin Accounts tab (plan §4.5). The app is pseudonymous: a per-section,
// scope-filtered table of HANDLE · section · latest check-in · participation ×2
// (in-class rate, current-quiz committed) · chips (Never signed in / Low
// participation / Struggling). Actions: emergency Add (mint), Reveal / Re-mint
// (CodeCell), Delete (confirmed drops; refuses preview), section move.
// Find-by-handle quick-jump + one-click at-risk CSV export. The identity-era
// roster import, inline name/email/github editing, and enrollment lock are gone.

// "signals" = most at-risk signals first; the default sort while the At-risk
// filter is active (a column click overrides).
type SortKey = "handle" | "checkin" | "inclass" | "quiz" | "signals";

export default function AccountsTab({ scope }: { scope: string }) {
  const [rows, setRows] = useState<RosterRow[]>([]);
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [sectionFilter, setSectionFilter] = useState("all");
  const [chips, setChips] = useState<Set<string>>(new Set());
  const [atRisk, setAtRisk] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("handle");
  const [sortAsc, setSortAsc] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [findHandle, setFindHandle] = useState("");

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

  const toggleAtRisk = () =>
    setAtRisk((v) => {
      const next = !v;
      if (next) {
        setSortKey("signals");
        setSortAsc(true);
      } else if (sortKey === "signals") {
        setSortKey("handle");
        setSortAsc(true);
      }
      return next;
    });

  const clickSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((a) => !a);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  // Find-by-handle quick-jump: normalize + match the loaded list, navigate to
  // that account's dossier (client-side filter is fine per plan §2.4).
  const jumpToHandle = (e: React.FormEvent) => {
    e.preventDefault();
    const q = findHandle.trim().toUpperCase().replace(/\s/g, "");
    if (!q) return;
    const hit = rows.find((r) => {
      const h = r.handle.toUpperCase();
      return h === q || h === `S-${q}` || h.replace("S-", "") === q.replace("S-", "");
    });
    if (hit) {
      window.location.href = `/admin/account/${hit.id}`;
    } else {
      setNotice(`No account with handle "${findHandle.trim()}" in the loaded list.`);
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
          const d = atRiskSignals(b).length - atRiskSignals(a).length;
          if (d !== 0) return d * dir;
          return a.handle.localeCompare(b.handle);
        }
        case "checkin": {
          const d = checkinRank(a) - checkinRank(b);
          if (d !== 0) return d * dir;
          return (b.checkin?.created_on ?? "").localeCompare(a.checkin?.created_on ?? "");
        }
        case "inclass": {
          const ar = a.in_class.rate;
          const br = b.in_class.rate;
          if (ar === null && br === null) return a.handle.localeCompare(b.handle);
          if (ar === null) return 1;
          if (br === null) return -1;
          return (ar - br) * dir;
        }
        case "quiz":
          return (a.quiz.committed - b.quiz.committed) * dir;
        default:
          return a.handle.localeCompare(b.handle) * dir;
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
        Loading accounts…
      </p>
    );
  }

  return (
    <div className="admin-roster">
      <div className="card admin-spread">
        <h2>Accounts</h2>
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
          <form className="admin-inline-label" onSubmit={jumpToHandle}>
            <input
              type="text"
              value={findHandle}
              onChange={(e) => setFindHandle(e.target.value)}
              placeholder="Find handle (S-…)"
              aria-label="find by handle"
            />
            <button type="submit" className="btn btn-small">
              Go
            </button>
          </form>
          <button type="button" className="btn btn-small" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? "Close add" : "Add"}
          </button>
          <a className="btn btn-small" href={exportHref}>
            Export at-risk CSV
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

      {showAdd && (
        <AddAccountCard
          sections={sections}
          onDone={async (msg) => {
            setNotice(msg);
            await load();
          }}
        />
      )}

      <div className="admin-chips" role="group" aria-label="Account filters">
        <button
          type="button"
          className={atRisk ? "admin-chip active" : "admin-chip"}
          aria-pressed={atRisk}
          onClick={toggleAtRisk}
          title="Any concerning signal — never signed in, low participation, or a struggling check-in. Sorted most signals first; the row's chips show why."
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
                <button type="button" className="admin-sort" onClick={() => clickSort("handle")}>
                  Handle{arrow("handle")}
                </button>
              </th>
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
                  title="In-class submissions ÷ sessions held for their section (from their enrollment date)"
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
              <th>Chips</th>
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
                <td colSpan={8} className="muted">
                  No accounts match{chips.size > 0 || atRisk ? " the active filters" : ""}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted small admin-formula-note">
        In-class = non-warm-up submissions ÷ non-warm-up sessions held for the account&apos;s
        section from their enrollment date (&ldquo;—&rdquo; until a session has been held). Quiz =
        committed items on that section&apos;s current quiz. Two plain columns by design — no
        composite score.
      </p>
    </div>
  );
}
