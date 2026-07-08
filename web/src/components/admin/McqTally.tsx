"use client";

import type { Monitor, MonitorField } from "./liveClass";

// Per-MCQ-field answer tally for the live monitor (split out of
// LiveClassTab.tsx). Callers pass preview-filtered submissions — an instructor
// testing the question must not skew the class read.

export default function McqTally({
  field,
  submissions,
}: {
  field: MonitorField;
  submissions: Monitor["submissions"];
}) {
  if (field.type !== "mcq" || !field.choices) return null;
  const counts = new Map<string, number>();
  let total = 0;
  for (const s of submissions) {
    const v = s.responses[field.id];
    if (v) {
      counts.set(v, (counts.get(v) ?? 0) + 1);
      total += 1;
    }
  }
  return (
    <div className="admin-tally">
      <div className="admin-tally-q">
        {field.label} <span className="muted small">({total} answered)</span>
      </div>
      {field.choices.map((c) => {
        const n = counts.get(c.id) ?? 0;
        const pct = total ? Math.round((n / total) * 100) : 0;
        const correct = field.correct_choice === c.id;
        return (
          <div key={c.id} className={`admin-tally-row${correct ? " correct" : ""}`}>
            <span className="admin-tally-label">
              {c.text}
              {correct ? " ✓" : ""}
            </span>
            <div className="admin-tally-bar-wrap">
              <div className="admin-tally-bar" style={{ width: `${pct}%` }} />
            </div>
            <span className="admin-tally-count">
              {n} ({pct}%)
            </span>
          </div>
        );
      })}
    </div>
  );
}
