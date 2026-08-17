"use client";

import { useEffect, useState } from "react";
import { formatCodeForDisplay } from "@/lib/core/identifier";
import { errorText } from "./helpers";
import type { SectionInfo } from "./types";

// EMERGENCY in-person mint (plan §2.2.7): the ONLY in-app account-creation path.
// Section picker only — the app is pseudonymous, so there is no name/email/
// github to type. A random handle + 12-char code are minted and shown once.

export default function AddAccountCard({
  sections,
  onDone,
}: {
  sections: SectionInfo[];
  onDone: (msg: string) => Promise<void>;
}) {
  const [section, setSection] = useState(sections[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [minted, setMinted] = useState<{ handle: string; code: string } | null>(null);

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
        body: JSON.stringify({ section_id: section }),
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        handle?: string;
        code?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.ok || !body.handle || !body.code) {
        throw new Error(body?.error ?? "add_failed");
      }
      setMinted({ handle: body.handle, code: body.code });
      await onDone(
        `Minted ${body.handle} — code ${formatCodeForDisplay(body.code)}. Note who got it in your own records now — this app stores no names.`
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "add_failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card admin-addcard" onSubmit={submit}>
      <h3>Emergency in-person mint</h3>
      <p className="small muted">
        Hand the student the handle + code shown after minting, and note who got
        it in your own records — this app stores no names. Bulk creation is the
        offline minter (<code>provision_codes.py</code>), not this button.
      </p>
      <div className="admin-row">
        <label className="admin-inline-label">
          Section{" "}
          <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="section">
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy || !section}>
          {busy ? "Minting…" : "Mint account + code"}
        </button>
      </div>
      {minted && (
        <p className="admin-notice" role="status">
          <strong>{minted.handle}</strong> — code{" "}
          <code>{formatCodeForDisplay(minted.code)}</code> (copy it now; it shows
          masked from here on).
        </p>
      )}
      {err && <p className="admin-error">{errorText(err)}</p>}
    </form>
  );
}
