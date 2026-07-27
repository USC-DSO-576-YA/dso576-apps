"use client";

import { useState } from "react";
import CodeCell from "./CodeCell";
import { checkinDot, errorText, fmtAge, fmtRate } from "./helpers";
import type { RosterRow, SectionInfo } from "./types";

// One roster row: view + inline edit + code cell.

// Shown inline (NOT window.confirm) before a section move is saved — the move
// has real side effects the admin must acknowledge. Exported for tests.
export const SECTION_MOVE_WARNING =
  "Moving sections: participation is recomputed against the new section's sessions; " +
  "their current quiz follows the new section's schedule; any provisioned repo stays " +
  "in the old org — re-provision if the sections belong to different instructors.";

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
      const res = await fetch("/api/admin/accounts/account", {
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
        <a href={`/admin/account/${row.id}`} className="admin-student-link">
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
        <CodeCell accountId={row.id} hasCode={row.has_code} />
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
