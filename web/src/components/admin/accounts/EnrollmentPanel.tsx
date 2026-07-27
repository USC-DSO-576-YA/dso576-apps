"use client";

import { useState } from "react";
import type { SectionInfo } from "./types";

// Enrollment lock toggle (phase 1 ↔ phase 2), per section.

export default function EnrollmentPanel({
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
