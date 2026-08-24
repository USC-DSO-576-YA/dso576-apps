"use client";

import { useEffect, useMemo, useState } from "react";
import { useApiGet } from "@/components/shared/useApiGet";
import { normalizeGradescopeUrl, weekSlug } from "@/lib/hw/homework";

// The admin Homework tab (plan §2.3/§4.4): section picker (scope-filtered
// server-side by GET /api/admin/hw) → the 13-week grid. Each week edits the
// shared course repo / Gradescope assignment / instructions / due items, and
// copies to the same instructor's other sections (POST /copy). Per-student
// GitHub provisioning is GONE (de-identification) — students clone one shared
// repo per week. Defaults are auto-created on first view.
// (Fuller polish of this tab is wave 4.)

interface Section {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
}

interface WeekRow {
  section_id: string;
  quiz_number: number;
  clone_repo: string | null;
  gradescope_url: string | null;
  instructions_md: string;
  due_items: string[];
}

interface WeekDraft {
  clone_repo: string;
  gradescope_url: string;
  instructions_md: string;
  due_items: string; // textarea, one per line
}

function toDraft(w: WeekRow): WeekDraft {
  return {
    clone_repo: w.clone_repo ?? "",
    gradescope_url: w.gradescope_url ?? "",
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
    const gradescopeRaw = draft.gradescope_url.trim();
    if (gradescopeRaw && !normalizeGradescopeUrl(gradescopeRaw)) {
      setNotice(
        `Week ${n}: enter a Gradescope assignment URL (courses/…/assignments/…).`
      );
      return;
    }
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
            clone_repo: draft.clone_repo.trim() || null,
            gradescope_url: gradescopeRaw || null,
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
    if (
      !window.confirm(
        `Copy week ${n}'s repo, Gradescope link, instructions, and due items to: ${names}?`
      )
    )
      return;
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
                <code className="admin-week-prefix">
                  {w.clone_repo ?? "no repo set"}
                </code>
                <span className="admin-week-due">{w.due_items.join(" · ")}</span>
              </button>
              {expanded && draft && (
                <div className="admin-week-body">
                  <label>
                    Course repo (org/name)
                    <input
                      type="text"
                      value={draft.clone_repo}
                      placeholder={`e.g. USC-DSO-576-PS/${weekSlug(n) ?? "<slug-for-that-week>"}`}
                      onChange={(e) => setDraft(n, { clone_repo: e.target.value })}
                    />
                    {weekSlug(n) && (
                      <small className="admin-week-hint">
                        Week {n}&rsquo;s conventional repo name is the slug{" "}
                        <code>{weekSlug(n)}</code> — so <code>{`<org>/${weekSlug(n)}`}</code>.
                      </small>
                    )}
                  </label>
                  <label>
                    Gradescope assignment URL
                    <input
                      type="url"
                      aria-invalid={
                        Boolean(
                          draft.gradescope_url.trim() &&
                            !normalizeGradescopeUrl(draft.gradescope_url)
                        ) || undefined
                      }
                      aria-describedby={`gradescope-hint-${n}`}
                      value={draft.gradescope_url}
                      placeholder="https://www.gradescope.com/courses/…/assignments/…"
                      onChange={(e) => setDraft(n, { gradescope_url: e.target.value })}
                    />
                    <small id={`gradescope-hint-${n}`} className="admin-week-hint">
                      You can paste the instructor <code>/outline/edit</code> URL; students
                      will receive the assignment page only.
                    </small>
                  </label>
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
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
