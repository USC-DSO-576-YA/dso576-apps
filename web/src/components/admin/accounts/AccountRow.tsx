"use client";

import { useState } from "react";
import CodeCell from "./CodeCell";
import CopyHandle from "../CopyHandle";
import { CHIP_DEFS, checkinDot, errorText, fmtDate, fmtRate } from "./helpers";
import type { RosterRow, SectionInfo } from "./types";

// One Accounts-tab row: handle (click-to-copy + dossier link), section (move for
// super-admin), code cell, latest check-in, participation ×2, chips, Delete.
// The app is pseudonymous — there is no name/email/github to edit; section move
// and Delete (confirmed drops) are the only mutations here.

// Shown inline (NOT window.confirm) before a section move is saved.
export const SECTION_MOVE_WARNING =
  "Moving sections: participation is recomputed against the new section's sessions, " +
  "and their current quiz follows the new section's schedule.";

export default function AccountRow({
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
  const [section, setSection] = useState(row.section_id ?? "");
  const [busy, setBusy] = useState(false);
  const [rowErr, setRowErr] = useState<string | null>(null);
  const [confirmingMove, setConfirmingMove] = useState(false);

  const canMoveSection = scope === "all";
  const movingSection = canMoveSection && Boolean(section) && section !== row.section_id;

  const saveMove = async () => {
    if (movingSection && !confirmingMove) {
      setConfirmingMove(true);
      return;
    }
    setBusy(true);
    setRowErr(null);
    try {
      const res = await fetch("/api/admin/accounts/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, section_id: section }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "save_failed");
      setConfirmingMove(false);
      await onChanged();
    } catch (e) {
      setRowErr(e instanceof Error ? e.message : "save_failed");
    } finally {
      setBusy(false);
    }
  };

  const del = async () => {
    if (
      !window.confirm(
        `Delete ${row.handle}? This is for CONFIRMED DROPS only and cascades all of their work. This cannot be undone.`
      )
    ) {
      return;
    }
    setBusy(true);
    setRowErr(null);
    try {
      const res = await fetch("/api/admin/accounts/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "delete_failed");
      await onChanged();
    } catch (e) {
      setRowErr(e instanceof Error ? e.message : "delete_failed");
    } finally {
      setBusy(false);
    }
  };

  const dot = checkinDot(row.checkin?.status);
  const chips = CHIP_DEFS.filter((c) => c.test(row));

  return (
    <tr className={row.checkin?.status === "struggling" ? "admin-row-struggling" : undefined}>
      <td>
        <CopyHandle handle={row.handle} />{" "}
        <a href={`/admin/account/${row.id}`} className="admin-student-link" title="Open dossier">
          →
        </a>
        {row.first_login_on === null && (
          <span className="admin-flag" title="first_login_on IS NULL — code not yet used">
            never signed in
          </span>
        )}
      </td>
      <td className="small">
        {canMoveSection ? (
          <select
            value={section}
            onChange={(e) => {
              setSection(e.target.value);
              setConfirmingMove(false);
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
          row.section_label ?? "—"
        )}
      </td>
      <td>
        <CodeCell accountId={row.id} hasCode={row.has_code} />
      </td>
      <td className="small">
        <span className={`admin-dot ${dot.cls}`} title={dot.label} aria-label={dot.label}>
          {dot.glyph}
        </span>{" "}
        {row.checkin ? fmtDate(row.checkin.created_on) : "—"}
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
      <td className="small admin-row-chips">
        {chips.map((c) => (
          <span key={c.id} className={`admin-chip-badge chip-${c.id}`}>
            {c.label}
          </span>
        ))}
        {(row.instructor_note ?? "").trim() && (
          <span className="admin-chip-badge chip-note" title={row.instructor_note ?? ""}>
            note
          </span>
        )}
      </td>
      <td className="admin-actions">
        {movingSection && (
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={saveMove}
            disabled={busy}
            title={SECTION_MOVE_WARNING}
          >
            {busy ? "…" : confirmingMove ? "Confirm move" : "Move"}
          </button>
        )}
        <button type="button" className="btn btn-small admin-danger" onClick={del} disabled={busy}>
          Delete
        </button>
        {confirmingMove && !rowErr && (
          <span className="admin-error small" role="alert">
            {SECTION_MOVE_WARNING}
          </span>
        )}
        {rowErr && <span className="admin-error small">{errorText(rowErr)}</span>}
      </td>
    </tr>
  );
}
