"use client";

import { useCallback, useEffect, useState } from "react";
import { QUIZZES } from "@/lib/quiz/quizzes";
import { INSTRUCTOR_IDS, type InstructorId } from "@/lib/core/instructors";

// The "Preview as student" bar (development/log/2026-07-07-preview-mode.md) —
// rendered by AdminShell ABOVE the tabs so it is visible on every tab. Drives
// the caller's per-instructor preview student via /api/admin/preview:
// section dropdown (ALL sections, both instructors' — deliberately no scope
// restriction), quiz override (13 quizzes + "follow section"), Start preview
// (POSTs, then opens '/' in a NEW tab — the POST set the dso_session cookie,
// so the tab lands signed in as the preview student), Reset quiz N attempt,
// and a current-state line. The super-admin ('all') gets a ps/ya picker.

interface SectionOption {
  id: string;
  label: string;
  instructor_name: string | null;
}

interface PreviewState {
  owner: string;
  handle: string;
  section_id: string | null;
  section_label: string | null;
  pinned_quiz_number: number | null;
  section_quiz_number: number | null;
  effective_quiz_number: number | null;
}

const FOLLOW_SECTION = 0; // dropdown sentinel for "no override"

export default function PreviewBar({ scope }: { scope: string }) {
  const [as, setAs] = useState<InstructorId>(INSTRUCTOR_IDS[0]);
  const [sections, setSections] = useState<SectionOption[]>([]);
  const [state, setState] = useState<PreviewState | null>(null);
  const [sectionSel, setSectionSel] = useState<string>("");
  const [quizSel, setQuizSel] = useState<number>(FOLLOW_SECTION);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const asParam = scope === "all" ? `?as=${as}` : "";

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/preview${asParam}`, { cache: "no-store" });
      if (!res.ok) {
        setNotice("Couldn’t load the preview state.");
        return;
      }
      const d = (await res.json()) as PreviewState & { ok?: boolean };
      setState(d);
      setSectionSel(d.section_id ?? "");
      setQuizSel(d.pinned_quiz_number ?? FOLLOW_SECTION);
      setNotice(null);
    } catch {
      setNotice("Couldn’t load the preview state.");
    }
  }, [asParam]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    fetch("/api/sections", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { sections?: SectionOption[] } | null) => {
        if (alive && d?.sections) setSections(d.sections);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const startPreview = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section_id: sectionSel || null,
          quiz_number: quizSel === FOLLOW_SECTION ? null : quizSel,
          ...(scope === "all" ? { as } : {}),
        }),
      });
      const d = (await res.json().catch(() => null)) as
        | (PreviewState & { ok?: boolean; error?: string })
        | null;
      if (!res.ok || !d?.ok) {
        setNotice(`Couldn’t start the preview${d?.error ? ` (${d.error})` : ""}.`);
        return;
      }
      setState(d);
      // The POST set the preview student's session cookie on THIS browser —
      // a fresh tab now lands signed in as the preview student.
      window.open("/", "_blank", "noopener");
    } catch {
      setNotice("Network problem — try again.");
    } finally {
      setBusy(false);
    }
  };

  const resetQuiz = quizSel !== FOLLOW_SECTION ? quizSel : state?.effective_quiz_number ?? null;

  const resetAttempt = async () => {
    if (resetQuiz === null) return;
    if (
      !window.confirm(
        `Delete the preview student's quiz ${resetQuiz} attempt? Real students are untouched.`
      )
    ) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/preview/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quiz_number: resetQuiz,
          ...(scope === "all" ? { as } : {}),
        }),
      });
      const d = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      setNotice(
        res.ok && d?.ok
          ? `Quiz ${resetQuiz} attempt reset — the next preview starts fresh.`
          : `Couldn’t reset${d?.error ? ` (${d.error})` : ""}.`
      );
    } catch {
      setNotice("Network problem — try again.");
    } finally {
      setBusy(false);
    }
  };

  const stateLine = state
    ? `${state.handle}: ${state.section_label ?? "no section"} · ${
        state.pinned_quiz_number !== null
          ? `Quiz ${state.pinned_quiz_number} (override)`
          : state.section_quiz_number !== null
            ? `Quiz ${state.section_quiz_number} (follows section)`
            : "no quiz"
      }`
    : "…";

  return (
    <div className="admin-previewbar" role="group" aria-label="Preview as student">
      <span className="admin-previewbar-title">Preview as student</span>

      {scope === "all" && (
        <label>
          As
          <select value={as} onChange={(e) => setAs(e.target.value as InstructorId)}>
            {INSTRUCTOR_IDS.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
      )}

      <label>
        Section
        <select value={sectionSel} onChange={(e) => setSectionSel(e.target.value)}>
          <option value="">No section</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>

      <label>
        Quiz
        <select value={quizSel} onChange={(e) => setQuizSel(Number(e.target.value))}>
          <option value={FOLLOW_SECTION}>Follow section</option>
          {QUIZZES.map((q) => (
            <option key={q.quiz_number} value={q.quiz_number}>
              Quiz {q.quiz_number}
            </option>
          ))}
        </select>
      </label>

      <button
        type="button"
        className="btn btn-primary btn-small"
        onClick={() => void startPreview()}
        disabled={busy}
      >
        Start preview ↗
      </button>

      <button
        type="button"
        className="btn btn-small"
        onClick={() => void resetAttempt()}
        disabled={busy || resetQuiz === null}
        title="Delete the preview student's attempt for this quiz so it starts fresh"
      >
        Reset quiz {resetQuiz ?? "—"} attempt
      </button>

      <span className="admin-previewbar-state small muted">{stateLine}</span>

      {notice && (
        <span className="admin-previewbar-notice small" role="status">
          {notice}
        </span>
      )}
    </div>
  );
}
