"use client";

import { useCallback, useEffect, useState } from "react";
import PromptView from "./PromptView";
import type { QuestionField, QuestionRow } from "@/lib/types";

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
    fields: JSON.parse(JSON.stringify(q.fields)),
  };
}

export default function QuestionManager({ onChanged }: { onChanged?: () => void }) {
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importText, setImportText] = useState("");
  const [replaceAll, setReplaceAll] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/questions", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setQuestions(d.questions ?? []);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const refresh = async () => { await load(); onChanged?.(); };

  // ---- field editing helpers ----
  const setField = (i: number, patch: Partial<QuestionField>) => {
    setDraft((d) => d && { ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  };
  const addField = (type: "text" | "mcq") => {
    setDraft((d) => {
      if (!d) return d;
      const id = `field${d.fields.length + 1}`;
      const base: QuestionField =
        type === "text"
          ? { id, type, label: "", required: true }
          : { id, type, label: "", required: true, choices: [
              { id: "a", text: "" }, { id: "b", text: "" },
            ], correct_choice: undefined };
      return { ...d, fields: [...d.fields, base] };
    });
  };
  const removeField = (i: number) =>
    setDraft((d) => d && { ...d, fields: d.fields.filter((_, j) => j !== i) });

  const setChoice = (fi: number, ci: number, text: string) =>
    setDraft((d) => d && {
      ...d,
      fields: d.fields.map((f, j) =>
        j === fi ? { ...f, choices: (f.choices ?? []).map((c, k) => (k === ci ? { ...c, text } : c)) } : f
      ),
    });
  const addChoice = (fi: number) =>
    setDraft((d) => d && {
      ...d,
      fields: d.fields.map((f, j) => {
        if (j !== fi) return f;
        const next = (f.choices ?? []).length;
        return { ...f, choices: [...(f.choices ?? []), { id: LETTERS[next] ?? `c${next}`, text: "" }] };
      }),
    });
  const removeChoice = (fi: number, ci: number) =>
    setDraft((d) => d && {
      ...d,
      fields: d.fields.map((f, j) =>
        j === fi ? { ...f, choices: (f.choices ?? []).filter((_, k) => k !== ci) } : f
      ),
    });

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
    const res = await fetch("/api/admin/questions", {
      method: draft.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error ?? "Could not save");
      return;
    }
    setDraft(null);
    await refresh();
  };

  const archive = async (id: string, archived: boolean) => {
    if (archived) {
      await fetch(`/api/admin/questions`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, archived: false }),
      });
    } else {
      await fetch(`/api/admin/questions?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    }
    await refresh();
  };

  const move = async (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= questions.length) return;
    const a = questions[i], b = questions[j];
    await Promise.all([
      fetch("/api/admin/questions", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: a.id, sort_order: b.sort_order }) }),
      fetch("/api/admin/questions", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: b.id, sort_order: a.sort_order }) }),
    ]);
    await refresh();
  };

  const doImport = async () => {
    setImportMsg(null);
    let parsed: unknown;
    try { parsed = JSON.parse(importText); } catch { setImportMsg("Not valid JSON"); return; }
    const res = await fetch("/api/admin/questions/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questions: parsed, replaceAll }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setImportMsg(d.error ?? "Import failed"); return; }
    setImportMsg(`Imported ${d.imported} question(s).`);
    setImportText("");
    await refresh();
  };

  // ---- render ----
  if (draft) {
    return (
      <div className="card">
        <h2>{draft.id ? "Edit question" : "New question"}</h2>
        {error && <p className="error">{error}</p>}
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <label>Slug (stable id)</label>
            <input type="text" value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} placeholder="end-of-class-reflection" />
          </div>
          <div style={{ width: 130 }}>
            <label>Default minutes</label>
            <input type="number" min={1} max={180} value={draft.default_minutes} onChange={(e) => setDraft({ ...draft, default_minutes: Number(e.target.value) })} />
          </div>
        </div>
        <label style={{ marginTop: 12 }}>Title</label>
        <input type="text" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="End-of-Class Reflection" />

        <label style={{ marginTop: 12 }}>Prompt (Markdown)</label>
        <textarea value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} />
        {draft.prompt.trim() && (
          <div className="qcontent" style={{ marginTop: 8 }}><PromptView text={draft.prompt} /></div>
        )}

        <label style={{ marginTop: 12 }}>Copyable input code (optional, Python)</label>
        <textarea value={draft.inputs} onChange={(e) => setDraft({ ...draft, inputs: e.target.value })} style={{ minHeight: 70 }} />

        <h3 style={{ marginTop: 18 }}>Fields</h3>
        {draft.fields.map((f, i) => (
          <div className="editor-field" key={i}>
            <div className="spread">
              <strong>{f.type === "mcq" ? "Multiple choice" : "Text"} field</strong>
              <button type="button" className="copy-btn" onClick={() => removeField(i)}>Remove</button>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <div style={{ width: 130 }}>
                <label>Field id</label>
                <input type="text" value={f.id} onChange={(e) => setField(i, { id: e.target.value })} />
              </div>
              <div style={{ flex: 1, minWidth: 200 }}>
                <label>Label</label>
                <input type="text" value={f.label} onChange={(e) => setField(i, { label: e.target.value })} placeholder="Most interesting thing you learned" />
              </div>
            </div>
            <label className="row" style={{ marginTop: 8, fontWeight: 400 }}>
              <input type="checkbox" style={{ width: "auto" }} checked={f.required === true} onChange={(e) => setField(i, { required: e.target.checked })} />
              <span>Required</span>
            </label>
            {f.type === "text" && (
              <div className="row" style={{ marginTop: 8 }}>
                <div style={{ width: 200 }}>
                  <label>Answer box size</label>
                  <select
                    value={f.size ?? "normal"}
                    onChange={(e) => setField(i, { size: e.target.value === "normal" ? undefined : (e.target.value as "short" | "long") })}
                  >
                    <option value="short">Short (one line)</option>
                    <option value="normal">Normal</option>
                    <option value="long">Long (paragraph)</option>
                  </select>
                </div>
              </div>
            )}
            {f.type === "mcq" && (
              <div style={{ marginTop: 10 }}>
                <label>Choices (select the correct one)</label>
                {(f.choices ?? []).map((c, ci) => (
                  <div className="choice-row" key={ci}>
                    <input type="radio" name={`correct-${i}`} checked={f.correct_choice === c.id} onChange={() => setField(i, { correct_choice: c.id })} title="Mark correct" />
                    <span className="muted small" style={{ width: 18 }}>{c.id}</span>
                    <input type="text" value={c.text} onChange={(e) => setChoice(i, ci, e.target.value)} placeholder={`Choice ${c.id}`} />
                    <button type="button" className="copy-btn" onClick={() => removeChoice(i, ci)}>✕</button>
                  </div>
                ))}
                <button type="button" className="secondary small-btn" onClick={() => addChoice(i)}>+ choice</button>
              </div>
            )}
          </div>
        ))}
        <div className="row">
          <button type="button" className="secondary small-btn" onClick={() => addField("text")}>+ Text field</button>
          <button type="button" className="secondary small-btn" onClick={() => addField("mcq")}>+ Multiple-choice field</button>
        </div>

        <div className="row" style={{ marginTop: 18 }}>
          <button type="button" onClick={() => void save()}>Save question</button>
          <button type="button" className="secondary" onClick={() => { setDraft(null); setError(null); }}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="card">
        <div className="spread">
          <h2 style={{ margin: 0 }}>Questions</h2>
          <button type="button" onClick={() => setDraft(emptyDraft())}>+ New question</button>
        </div>
        <p className="small muted">Open an existing question from the Run tab — no redeploy needed. Edits don&apos;t affect a question that is already live.</p>
        {questions.length === 0 && <p className="muted">No questions yet. Create one, or import the seed JSON below.</p>}
        {questions.map((q, i) => (
          <div className={`qlist-item${q.archived ? " archived" : ""}`} key={q.id}>
            <div>
              <strong>{q.title}</strong>
              <span className="pill">{q.slug}</span>
              {q.fields.some((f) => f.type === "mcq") && <span className="pill mcq">MCQ</span>}
              <span className="pill">{q.default_minutes}m</span>
              {q.archived && <span className="pill">archived</span>}
            </div>
            <div className="row">
              <button type="button" className="copy-btn" onClick={() => void move(i, -1)} disabled={i === 0}>↑</button>
              <button type="button" className="copy-btn" onClick={() => void move(i, 1)} disabled={i === questions.length - 1}>↓</button>
              <button type="button" className="copy-btn" onClick={() => setDraft(fromRow(q))}>Edit</button>
              <button type="button" className="copy-btn" onClick={() => void archive(q.id, q.archived)}>
                {q.archived ? "Restore" : "Archive"}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Import / Export JSON</h2>
        <p className="small muted">Paste a <code>{`{ "questions": [...] }`}</code> file (or a bare array). Existing slugs are updated; new ones are added.</p>
        <textarea value={importText} onChange={(e) => setImportText(e.target.value)} placeholder='{ "questions": [ ... ] }' />
        <label className="row" style={{ marginTop: 8, fontWeight: 400 }}>
          <input type="checkbox" style={{ width: "auto" }} checked={replaceAll} onChange={(e) => setReplaceAll(e.target.checked)} />
          <span>Replace all — archive questions not in this file</span>
        </label>
        {importMsg && <p className="small">{importMsg}</p>}
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" onClick={() => void doImport()} disabled={!importText.trim()}>Import</button>
          <a className="secondary" style={{ display: "inline-block", padding: "10px 18px", borderRadius: 8, border: "1px solid var(--cardinal)", color: "var(--cardinal)", fontWeight: 700, textDecoration: "none" }} href="/api/admin/questions/import" download>
            Export current JSON
          </a>
        </div>
      </div>
    </>
  );
}
