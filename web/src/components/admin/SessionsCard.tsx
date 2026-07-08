"use client";

import type { SessionItem } from "./liveClass";

// Past sessions + per-session CSV export (split out of LiveClassTab.tsx).

export default function SessionsCard({
  sessions,
  sectionLabelById,
}: {
  sessions: SessionItem[];
  sectionLabelById: Map<string, string>;
}) {
  return (
    <div className="card">
      <h2>Sessions &amp; export</h2>
      {sessions.length === 0 && <p className="muted">No sessions yet.</p>}
      {sessions.length > 0 && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Opened</th>
                <th>Section</th>
                <th>Run name</th>
                <th>Question</th>
                <th>Responses</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>
                    {new Date(s.opened_at).toLocaleString()}
                    {s.live && <span className="admin-pill live">live</span>}
                  </td>
                  <td>{sectionLabelById.get(s.section_id) ?? s.section_id}</td>
                  <td>{s.label ? <code>{s.label}</code> : <span className="muted">—</span>}</td>
                  <td>{s.title}</td>
                  <td>{s.submission_count}</td>
                  <td>
                    <a
                      className="btn btn-small"
                      href={`/api/admin/class/export?session=${s.id}`}
                      download
                    >
                      CSV
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
