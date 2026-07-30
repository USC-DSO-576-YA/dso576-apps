"use client";

import { useState } from "react";
import PromptView from "../shared/PromptView";
import InputsBox from "../shared/InputsBox";
import { useApiGet } from "../shared/useApiGet";
import QuestionFieldView from "@/components/shared/QuestionField";
import type { ClientField, QuestionField, QuestionRow } from "@/lib/class/types";

// The Questions tab (plan §6): the in-class question bank — list, create/edit/
// archive with a LIVE student-view preview (the exact /class rendering), JSON
// import/export, and a one-click starter-bank seed import
// (lib/class/questions.seed.json, served by POST …/import { seed: true }).
//
// Ported from in_class_work_app QuestionManager.tsx; endpoints moved to
// /api/admin/class/questions*.

interface Draft {
  id?: string;
  slug: string;
  title: string;
  prompt: string;
  inputs: string;
  default_minutes: number;
  fields: QuestionField[];
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

function emptyDraft(): Draft {
  return {
    slug: "",
    title: "",
    prompt: "",
    inputs: "",
    default_minutes: 5,
    fields: [{ id: "response", type: "text", label: "Your response", required: true }],
  };
}

function fromRow(q: QuestionRow): Draft {
  return {
    id: q.id,
    slug: q.slug,
    title: q.title,
    prompt: q.prompt,
    inputs: q.inputs ?? "",
    default_minutes: q.default_minutes,
    fields: JSON.parse(JSON.stringify(q.fields)) as QuestionField[],
  };
}

function toPreviewField(f: QuestionField): ClientField {
  return {
    id: f.id,
    type: f.type,
    label: f.label,
    required: f.required === true,
    size: f.type === "text" && (f.size === "short" || f.size === "long") ? f.size : null,
    choices: f.type === "mcq" ? (f.choices ?? []).map((c) => ({ id: c.id, text: c.text })) : null,
  };
}

/** The exact student-view rendering of a draft (same components as /class). */
function StudentPreview({ draft }: { draft: Draft }) {
  return (
    <div className="admin-preview-panel">
      <h3>Student view (live preview)</h3>
      <div className="work-area class-area admin-preview">
        <h2 style={{ marginTop: 0 }}>{draft.title.trim() || "Untitled question"}</h2>
        {draft.prompt.trim() && (
          <div className="qcontent">
            <PromptView text={draft.prompt} />
          </div>
        )}
        {draft.inputs.trim() && <InputsBox md={draft.inputs} />}
        <div className="stack">
          {draft.fields.map((f, i) => (
            <QuestionFieldView
              key={`${f.id}-${i}`}
              field={toPreviewField(f)}
              value=""
              onChange={() => {}}
              disabled
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function QuestionsTab() {
  // Error + retry on failure (AccountsTab pattern) — a failed load must never
  // masquerade as "No questions yet". ONE error state at a time: before the
  // first successful load, failures render the "error" block (load-failed +
  // retry); after it, failures render the banner over the kept list (a
  // successful reload clears it — no permanent stale "Couldn't refresh").
  const listQ = useApiGet<{ ok?: boolean; questions?: QuestionRow[] }>(
    "/api/admin/class/questions"
  );
  const load = listQ.retry;
  const questions = listQ.data?.questions ?? [];
  const listState: "loading" | "error" | "ready" = listQ.data
    ? "ready"
    : listQ.error
      ? "error"
      : "loading";
  // Mutation failures (archive/reorder) share the banner slot with refresh
  // failures; each mutation clears it before acting, like the old listErr.
  const [mutErr, setMutErr] = useState<string | null>(null);
  const listErr =
    mutErr ??
    (listQ.data && listQ.error
      ? "Couldn't refresh the question bank — check your connection."
      : null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importText, setImportText] = useState("");
  const [replaceAll, setReplaceAll] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // ---- field editing helpers ----
  const setField = (i: number, patch: Partial<QuestionField>) =>
    setDraft((d) => d && { ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });

  const addField = (type: "text" | "mcq" | "code") =>
    setDraft((d) => {
      if (!d) return d;
      const id = `field${d.fields.length + 1}`;
      const base: QuestionField =
        type === "text" || type === "code"
          ? { id, type, label: "", required: true }
          : {
              id,
              type,
              label: "",
              required: true,
              choices: [
                { id: "a", text: "" },
                { id: "b", text: "" },
              ],
              correct_choice: undefined,
            };
      return { ...d, fields: [...d.fields, base] };
    });

  const removeField = (i: number) =>
    setDraft((d) => d && { ...d, fields: d.fields.filter((_, j) => j !== i) });

  const setChoice = (fi: number, ci: number, text: string) =>
    setDraft(
      (d) =>
        d && {
          ...d,
          fields: d.fields.map((f, j) =>
            j === fi
              ? { ...f, choices: (f.choices ?? []).map((c, k) => (k === ci ? { ...c, text } : c)) }
              : f
          ),
        }
    );

  const addChoice = (fi: number) =>
    setDraft(
      (d) =>
        d && {
          ...d,
          fields: d.fields.map((f, j) => {
            if (j !== fi) return f;
            const next = (f.choices ?? []).length;
            return { ...f, choices: [...(f.choices ?? []), { id: LETTERS[next] ?? `c${next}`, text: "" }] };
          }),
        }
    );

  const removeChoice = (fi: number, ci: number) =>
    setDraft(
      (d) =>
        d && {
          ...d,
          fields: d.fields.map((f, j) =>
            j === fi ? { ...f, choices: (f.choices ?? []).filter((_, k) => k !== ci) } : f
          ),
        }
    );

  const save = async () => {
    if (!draft) return;
    setError(null);
    const payload = {
      ...(draft.id ? { id: draft.id } : {}),
      slug: draft.slug.trim(),
      title: draft.title.trim(),
      prompt: draft.prompt,
      inputs: draft.inputs.trim() ? draft.inputs : null,
      default_minutes: draft.default_minutes,
      fields: draft.fields,
    };
    try {
      const res = await fetch("/api/admin/class/questions", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setError(d.error ?? "Could not save");
        return;
      }
    } catch {
      setError("Could not save — network problem. Your draft is still here; try again.");
      return;
    }
    setDraft(null);
    await load();
  };

  const archive = async (id: string, archived: boolean) => {
    setMutErr(null);
    try {
      const res = archived
        ? await fetch("/api/admin/class/questions", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, archived: false }),
          })
        : await fetch(`/api/admin/class/questions?id=${encodeURIComponent(id)}`, {
            method: "DELETE",
          });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setMutErr(
          `Could not ${archived ? "restore" : "archive"} (${d.error ?? res.status}).`
        );
        return;
      }
    } catch {
      setMutErr(`Could not ${archived ? "restore" : "archive"} — network problem.`);
      return;
    }
    await load();
  };

  const move = async (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= questions.length) return;
    const a = questions[i],
      b = questions[j];
    setMutErr(null);
    let failMsg: string | null = null;
    try {
      const results = await Promise.all([
        fetch("/api/admin/class/questions", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: a.id, sort_order: b.sort_order }),
        }),
        fetch("/api/admin/class/questions", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: b.id, sort_order: a.sort_order }),
        }),
      ]);
      if (results.some((r) => !r.ok)) {
        failMsg = "Could not reorder — reloading the current order.";
      }
    } catch {
      failMsg = "Could not reorder — network problem.";
    }
    // Reload first — a successful load clears listErr, so the reorder error
    // must be (re)stamped after it to survive.
    await load();
    if (failMsg) setMutErr(failMsg);
  };

  const doImport = async () => {
    setImportMsg(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(importText);
    } catch {
      setImportMsg("Not valid JSON");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/class/questions/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions: parsed, replaceAll }),
      });
      const d = (await res.json().catch(() => ({}))) as { imported?: number; error?: string };
      if (!res.ok) {
        setImportMsg(d.error ?? "Import failed");
        return;
      }
      setImportMsg(`Imported ${d.imported} question(s).`);
      setImportText("");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const importSeed = async () => {
    if (
      !window.confirm(
        "Import the bundled question bank (starter templates + per-module mNN sets, …)? Existing slugs are updated; nothing is deleted."
      )
    ) {
      return;
    }
    setBusy(true);
    setImportMsg(null);
    try {
      const res = await fetch("/api/admin/class/questions/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seed: true }),
      });
      const d = (await res.json().catch(() => ({}))) as { imported?: number; error?: string };
      if (!res.ok) {
        setImportMsg(d.error ?? "Seed import failed");
        return;
      }
      setImportMsg(`Imported ${d.imported} bundled question(s).`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  // ---- editor view (with the live student preview alongside) ----
  if (draft) {
    return (
      <div className="admin-editor-split">
        <div className="card">
          <h2>{draft.id ? "Edit question" : "New question"}</h2>
          {error && <p className="admin-error">{error}</p>}
          <div className="admin-field-row">
            <label>
              Slug (stable id)
              <input
                type="text"
                value={draft.slug}
                onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                placeholder="end-of-class-reflection"
              />
            </label>
            <label>
              Default minutes
              <input
                type="number"
                min={1}
                max={180}
                value={draft.default_minutes}
                onChange={(e) => setDraft({ ...draft, default_minutes: Number(e.target.value) })}
              />
            </label>
          </div>
          <label>
            Title
            <input
              type="text"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="End-of-Class Reflection"
            />
          </label>
          <label>
            Prompt (Markdown)
            <textarea
              rows={5}
              value={draft.prompt}
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
            />
          </label>
          <label>
            Copyable input code (optional, Python)
            <textarea
              rows={3}
              value={draft.inputs}
              onChange={(e) => setDraft({ ...draft, inputs: e.target.value })}
            />
          </label>

          <h3>Fields</h3>
          {draft.fields.map((f, i) => (
            <div className="admin-editor-field" key={i}>
              <div className="admin-spread">
                <strong>
                  {f.type === "mcq" ? "Multiple choice" : f.type === "code" ? "Code (Python)" : "Text"} field
                </strong>
                <button type="button" className="btn-link" onClick={() => removeField(i)}>
                  Remove
                </button>
              </div>
              <div className="admin-field-row">
                <label>
                  Field id
                  <input
                    type="text"
                    value={f.id}
                    onChange={(e) => setField(i, { id: e.target.value })}
                  />
                </label>
                <label>
                  Label
                  <input
                    type="text"
                    value={f.label}
                    onChange={(e) => setField(i, { label: e.target.value })}
                    placeholder="Most interesting thing you learned"
                  />
                </label>
              </div>
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={f.required === true}
                  onChange={(e) => setField(i, { required: e.target.checked })}
                />
                <span>Required</span>
              </label>
              {f.type === "text" && (
                <label>
                  Answer box size
                  <select
                    value={f.size ?? "normal"}
                    onChange={(e) =>
                      setField(i, {
                        size:
                          e.target.value === "normal"
                            ? undefined
                            : (e.target.value as "short" | "long"),
                      })
                    }
                  >
                    <option value="short">Short (one line)</option>
                    <option value="normal">Normal</option>
                    <option value="long">Long (paragraph)</option>
                  </select>
                </label>
              )}
              {f.type === "mcq" && (
                <div role="radiogroup" aria-labelledby={`choices-label-${i}`}>
                  <label id={`choices-label-${i}`}>Choices (select the correct one)</label>
                  {(f.choices ?? []).map((c, ci) => (
                    <div className="admin-choice-row" key={ci}>
                      <input
                        type="radio"
                        name={`correct-${i}`}
                        checked={f.correct_choice === c.id}
                        onChange={() => setField(i, { correct_choice: c.id })}
                        title="Mark correct"
                      />
                      <span className="muted small">{c.id}</span>
                      <input
                        type="text"
                        value={c.text}
                        onChange={(e) => setChoice(i, ci, e.target.value)}
                        placeholder={`Choice ${c.id}`}
                      />
                      <button type="button" className="btn-link" onClick={() => removeChoice(i, ci)}>
                        ✕
                      </button>
                    </div>
                  ))}
                  <button type="button" className="btn btn-small" onClick={() => addChoice(i)}>
                    + choice
                  </button>
                </div>
              )}
            </div>
          ))}
          <div className="admin-row">
            <button type="button" className="btn btn-small" onClick={() => addField("text")}>
              + Text field
            </button>
            <button type="button" className="btn btn-small" onClick={() => addField("mcq")}>
              + Multiple-choice field
            </button>
            <button type="button" className="btn btn-small" onClick={() => addField("code")}>
              + Code (Python) field
            </button>
          </div>

          <div className="admin-row">
            <button type="button" className="btn btn-primary" onClick={() => void save()}>
              Save question
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </div>

        <StudentPreview draft={draft} />
      </div>
    );
  }

  // ---- bank list + import/export ----
  return (
    <>
      <div className="card">
        <div className="admin-spread">
          <h2>Question bank</h2>
          <button type="button" className="btn btn-primary" onClick={() => setDraft(emptyDraft())}>
            + New question
          </button>
        </div>
        <p className="small muted">
          Open a question from the Live Class tab — no redeploy needed. Edits don&apos;t affect a
          question that is already live (sessions snapshot the question).
        </p>
        {listState === "ready" && listErr && (
          <p className="admin-error" role="alert">
            {listErr}
          </p>
        )}
        {listState === "loading" && <p className="muted">Loading…</p>}
        {listState === "error" && (
          <p className="admin-error" role="alert">
            Couldn&rsquo;t load the question bank.{" "}
            <button type="button" className="btn-link" onClick={() => void load()}>
              Try again
            </button>
          </p>
        )}
        {listState === "ready" && questions.length === 0 && (
          <p className="muted">No questions yet. Create one, or import the starter bank below.</p>
        )}
        {questions.map((q, i) => (
          <div className={`admin-qlist-item${q.archived ? " archived" : ""}`} key={q.id}>
            <div>
              <strong>{q.title}</strong>
              <span className="admin-pill">{q.slug}</span>
              {q.fields.some((f) => f.type === "mcq") && <span className="admin-pill mcq">MCQ</span>}
              {q.fields.some((f) => f.type === "code") && <span className="admin-pill">code</span>}
              <span className="admin-pill">{q.default_minutes}m</span>
              {q.archived && <span className="admin-pill">archived</span>}
            </div>
            <div className="admin-row">
              <button
                type="button"
                className="btn-link"
                onClick={() => void move(i, -1)}
                disabled={i === 0}
                aria-label={`Move ${q.title} up`}
              >
                ↑
              </button>
              <button
                type="button"
                className="btn-link"
                onClick={() => void move(i, 1)}
                disabled={i === questions.length - 1}
                aria-label={`Move ${q.title} down`}
              >
                ↓
              </button>
              <button type="button" className="btn-link" onClick={() => setDraft(fromRow(q))}>
                Edit
              </button>
              <button type="button" className="btn-link" onClick={() => void archive(q.id, q.archived)}>
                {q.archived ? "Restore" : "Archive"}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Import / Export JSON</h2>
        <p className="small muted">
          Paste a <code>{`{ "questions": [...] }`}</code> file (or a bare array). Existing slugs are
          updated; new ones are added.
        </p>
        <textarea
          rows={5}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder='{ "questions": [ ... ] }'
          aria-label="Import JSON"
        />
        <label className="admin-check">
          <input
            type="checkbox"
            checked={replaceAll}
            onChange={(e) => setReplaceAll(e.target.checked)}
          />
          <span>Replace all — archive questions not in this file</span>
        </label>
        {importMsg && (
          <p className="small" role="status">
            {importMsg}
          </p>
        )}
        <div className="admin-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void doImport()}
            disabled={busy || !importText.trim()}
          >
            Import
          </button>
          <a className="btn" href="/api/admin/class/questions/import" download>
            Export current JSON
          </a>
          <button type="button" className="btn" onClick={() => void importSeed()} disabled={busy}>
            Import starter bank (seed)
          </button>
        </div>
      </div>
    </>
  );
}
