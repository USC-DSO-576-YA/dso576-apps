"use client";

import { useEffect, useState } from "react";
import { errorText } from "./helpers";
import type { SectionInfo } from "./types";

// Add one student (+ minted code shown once).

export default function AddAccountCard({
  sections,
  onDone,
}: {
  sections: SectionInfo[];
  onDone: (msg: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [github, setGithub] = useState("");
  const [section, setSection] = useState(sections[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!section && sections.length > 0) setSection(sections[0].id);
  }, [sections, section]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/accounts/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email: email.trim() || null,
          section_id: section,
          github_username: github.trim() || null,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "add_failed");
      setName("");
      setEmail("");
      setGithub("");
      await onDone(`Added ${name.trim()} — access code ${body.code} (copy it now; it shows masked from here on).`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "add_failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card admin-addcard" onSubmit={submit}>
      <h3>Add student</h3>
      <div className="admin-row">
        <input
          type="text"
          placeholder="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          aria-label="name"
        />
        <input
          type="email"
          placeholder="Email (optional)"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="email"
        />
        <input
          type="text"
          placeholder="GitHub (optional)"
          value={github}
          onChange={(e) => setGithub(e.target.value)}
          aria-label="github username"
        />
        <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="section">
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy || !section}>
          {busy ? "Adding…" : "Add + mint code"}
        </button>
      </div>
      {err && <p className="admin-error">{errorText(err)}</p>}
    </form>
  );
}
