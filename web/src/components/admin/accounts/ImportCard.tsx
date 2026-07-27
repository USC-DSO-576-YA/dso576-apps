"use client";

import { useEffect, useState } from "react";
import { errorText } from "./helpers";
import type { ImportReport, SectionInfo } from "./types";

// Per-section CSV import (re-runnable; import_roster.py semantics).

export default function ImportCard({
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
      const res = await fetch("/api/admin/accounts/import", {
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
