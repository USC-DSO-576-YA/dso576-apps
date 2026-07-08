"use client";

import { useEffect, useMemo, useState } from "react";
import { useApiGet } from "@/components/shared/useApiGet";

// The admin Homework tab (plan §6): section picker (scope-filtered server-side
// by GET /api/admin/hw) → the 13-week grid. Each week edits repo_prefix /
// template_repo / instructions_md / due_items (PATCH), copies to the same
// instructor's other sections (POST /copy), and provisions repos per §6a
// (POST /provision) with a per-student status report incl. skipped. Defaults
// are auto-created on first view (the GET runs ensureDefaultWeeks).

interface Section {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
}

interface WeekRow {
  section_id: string;
  quiz_number: number;
  repo_prefix: string;
  template_repo: string | null;
  instructions_md: string;
  due_items: string[];
}

interface ProvisionRow {
  student_id: string;
  name: string;
  email: string | null;
  status: string;
  repo_full_name: string | null;
  repo_url: string | null;
  error: string | null;
}

interface ProvisionReport {
  repo_prefix: string;
  total: number;
  invited: number;
  skipped: number;
  errors: number;
  note: string | null;
  results: ProvisionRow[];
  /** Chunked API: false while unprovisioned students remain (keep calling). */
  done: boolean;
  remaining: number;
}

interface WeekDraft {
  repo_prefix: string;
  template_repo: string;
  instructions_md: string;
  due_items: string; // textarea, one per line
}

function toDraft(w: WeekRow): WeekDraft {
  return {
    repo_prefix: w.repo_prefix,
    template_repo: w.template_repo ?? "",
    instructions_md: w.instructions_md,
    due_items: w.due_items.join("\n"),
  };
}

export default function AdminHomework({ scope }: { scope: string }) {
  const [sectionId, setSectionId] = useState<string>("");
  const [drafts, setDrafts] = useState<Record<number, WeekDraft>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [busyWeek, setBusyWeek] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [report, setReport] = useState<{ week: number; data: ProvisionReport } | null>(null);

  // Section list (scope-filtered by the API), then the picked section's weeks.
  const sectionsQ = useApiGet<{ ok?: boolean; sections?: Section[] }>("/api/admin/hw");
  const sections = useMemo(() => sectionsQ.data?.sections ?? [], [sectionsQ.data]);
  const weeksQ = useApiGet<{ ok?: boolean; weeks?: WeekRow[] }>(
    sectionId ? `/api/admin/hw?section=${encodeURIComponent(sectionId)}` : null
  );
  const weeks = useMemo(() => weeksQ.data?.weeks ?? [], [weeksQ.data]);

  // Auto-select the first real section once the list arrives.
  useEffect(() => {
    if (sectionId || sections.length === 0) return;
    const first = sections.find((s) => s.instructor_id !== null) ?? sections[0];
    if (first) setSectionId(first.id);
  }, [sections, sectionId]);

  // Fresh weeks (a load or a save's response) reset the editable drafts.
  useEffect(() => {
    setDrafts(Object.fromEntries(weeks.map((row) => [row.quiz_number, toDraft(row)])));
  }, [weeks]);

  const pickSection = (id: string) => {
    setNotice(null);
    setReport(null);
    setOpen(null);
    setSectionId(id); // the weeks hook refetches on the url change
  };

  // Load failures surface in the same notice slot the mutations use.
  const shownNotice =
    notice ??
    (weeksQ.error ? "Couldn't load that section's weeks." : null) ??
    (sectionsQ.error ? "Couldn't load sections." : null);

  const current = useMemo(
    () => sections.find((s) => s.id === sectionId) ?? null,
    [sections, sectionId]
  );
  // "My other sections" = same instructor, different id (empty for shared/debug).
  const copyTargets = useMemo(
    () =>
      current && current.instructor_id !== null
        ? sections.filter(
            (s) => s.instructor_id === current.instructor_id && s.id !== current.id
          )
        : [],
    [sections, current]
  );

  const setDraft = (n: number, patch: Partial<WeekDraft>) =>
    setDrafts((d) => ({ ...d, [n]: { ...d[n], ...patch } }));

  const save = async (n: number) => {
    const draft = drafts[n];
    if (!draft) return;
    setBusyWeek(n);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/hw", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section_id: sectionId,
          quiz_number: n,
          patch: {
            repo_prefix: draft.repo_prefix,
            template_repo: draft.template_repo.trim() || null,
            instructions_md: draft.instructions_md,
            due_items: draft.due_items
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean),
          },
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const d = (await res.json()) as { weeks?: WeekRow[] };
      if (d.weeks) {
        const fresh = d.weeks;
        weeksQ.setData((prev) => ({ ...(prev ?? { ok: true }), weeks: fresh }));
      }
      setNotice(`Week ${n} saved.`);
    } catch {
      setNotice(`Saving week ${n} failed — try again.`);
    } finally {
      setBusyWeek(null);
    }
  };

  const copy = async (n: number) => {
    if (copyTargets.length === 0) return;
    const names = copyTargets.map((s) => s.label).join(", ");
    if (!window.confirm(`Copy week ${n}'s settings to: ${names}?`)) return;
    setBusyWeek(n);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/hw/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from_section: sectionId,
          to_sections: copyTargets.map((s) => s.id),
          quiz_number: n,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setNotice(`Week ${n} copied to ${names}.`);
    } catch {
      setNotice(`Copying week ${n} failed — try again.`);
    } finally {
      setBusyWeek(null);
    }
  };

  const provision = async (n: number) => {
    const label = current?.label ?? sectionId;
    if (
      !window.confirm(
        `Provision week ${String(n).padStart(2, "0")} repos for every student in ${label}? ` +
          "Students who already have this week's repo are skipped."
      )
    ) {
      return;
    }
    setBusyWeek(n);
    setNotice(null);
    setReport(null);
    try {
      // The API is CHUNKED (≤15 unprovisioned students per call, so a big
      // section can't outlast one serverless invocation) — loop until done,
      // accumulating per-student rows. A student invited in an earlier chunk
      // reports "skipped" in later ones; keep the invited row (that's what
      // THIS click did).
      const merged = new Map<string, ProvisionRow>();
      let last: ProvisionReport | null = null;
      for (;;) {
        const res = await fetch("/api/admin/hw/provision", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ section_id: sectionId, quiz_number: n }),
        });
        const d = (await res.json().catch(() => null)) as
          | (ProvisionReport & { ok?: boolean; error?: string })
          | null;
        if (!res.ok || !d?.ok) {
          if (d?.error === "no_template") {
            setNotice(
              `Week ${n} has no template repo — set one in the grid first (or use the offline script for manual weeks).`
            );
          } else {
            setNotice(`Provisioning week ${n} failed (${d?.error ?? res.status}).`);
          }
          return;
        }
        for (const r of d.results) {
          const prev = merged.get(r.student_id);
          if (!prev || prev.status !== "invited") merged.set(r.student_id, r);
        }
        last = d;
        if (d.done) break;
        setNotice(
          `Provisioning week ${n}: ${merged.size}/${merged.size + d.remaining} students processed…`
        );
      }
      const results = [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
      setNotice(null);
      setReport({
        week: n,
        data: {
          ...last!,
          total: results.length,
          invited: results.filter((r) => r.status === "invited").length,
          skipped: results.filter((r) => r.status === "skipped").length,
          errors: results.filter((r) => r.status === "error").length,
          results,
          done: true,
          remaining: 0,
        },
      });
    } catch {
      setNotice(`Provisioning week ${n} failed — network problem.`);
    } finally {
      setBusyWeek(null);
    }
  };

  return (
    <div className="admin-hw">
      <div className="admin-controls">
        <label>
          Section
          <select value={sectionId} onChange={(e) => pickSection(e.target.value)}>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
                {s.instructor_name ? ` — ${s.instructor_name}` : " — shared"}
              </option>
            ))}
          </select>
        </label>
        <span className="admin-scope-note">Scope: {scope}</span>
      </div>

      {shownNotice && (
        <p className="admin-notice" role="status">
          {shownNotice}
        </p>
      )}

      <div className="admin-week-grid">
        {weeks.map((w) => {
          const n = w.quiz_number;
          const draft = drafts[n];
          const expanded = open === n;
          return (
            <div key={n} className={expanded ? "admin-week open" : "admin-week"}>
              <button
                type="button"
                className="admin-week-head"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : n)}
              >
                <span className="admin-week-num">Week {n}</span>
                <code className="admin-week-prefix">{w.repo_prefix}</code>
                <span className="admin-week-template">
                  {w.template_repo ?? "no template (manual/CLI week)"}
                </span>
                <span className="admin-week-due">{w.due_items.join(" · ")}</span>
              </button>
              {expanded && draft && (
                <div className="admin-week-body">
                  <div className="admin-field-row">
                    <label>
                      Repo prefix
                      <input
                        type="text"
                        value={draft.repo_prefix}
                        onChange={(e) => setDraft(n, { repo_prefix: e.target.value })}
                      />
                    </label>
                    <label>
                      Template repo (org/name; blank = manual/CLI week)
                      <input
                        type="text"
                        value={draft.template_repo}
                        placeholder="USC-DSO-576-PS/02-template"
                        onChange={(e) => setDraft(n, { template_repo: e.target.value })}
                      />
                    </label>
                  </div>
                  <label>
                    Instructions (markdown, shown on /hw)
                    <textarea
                      rows={5}
                      value={draft.instructions_md}
                      onChange={(e) => setDraft(n, { instructions_md: e.target.value })}
                    />
                  </label>
                  <label>
                    Due items (one per line)
                    <textarea
                      rows={3}
                      value={draft.due_items}
                      onChange={(e) => setDraft(n, { due_items: e.target.value })}
                    />
                  </label>
                  <div className="admin-week-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyWeek === n}
                      onClick={() => void save(n)}
                    >
                      Save week {n}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={busyWeek === n || copyTargets.length === 0}
                      title={
                        copyTargets.length === 0
                          ? "No other sections for this instructor"
                          : `Copy to ${copyTargets.map((s) => s.label).join(", ")}`
                      }
                      onClick={() => void copy(n)}
                    >
                      Copy to my other sections
                    </button>
                    <button
                      type="button"
                      className="btn admin-provision-btn"
                      disabled={busyWeek === n}
                      onClick={() => void provision(n)}
                    >
                      Provision week {String(n).padStart(2, "0")}
                    </button>
                  </div>

                  {report?.week === n && (
                    <div className="admin-report">
                      <h3>
                        Provisioning report — {report.data.invited} invited ·{" "}
                        {report.data.skipped} skipped · {report.data.errors} errors (of{" "}
                        {report.data.total})
                      </h3>
                      {report.data.note && <p className="admin-note">{report.data.note}</p>}
                      <table>
                        <thead>
                          <tr>
                            <th>Student</th>
                            <th>Status</th>
                            <th>Repo</th>
                            <th>Error</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.data.results.map((r) => (
                            <tr key={r.student_id} className={`report-${r.status}`}>
                              <td>{r.name}</td>
                              <td>{r.status}</td>
                              <td>
                                {r.repo_url ? (
                                  <a href={r.repo_url} target="_blank" rel="noreferrer">
                                    {r.repo_full_name}
                                  </a>
                                ) : (
                                  r.repo_full_name ?? "—"
                                )}
                              </td>
                              <td>{r.error ?? ""}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
