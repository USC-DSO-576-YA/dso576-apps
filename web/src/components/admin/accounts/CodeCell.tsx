"use client";

import { useState } from "react";
import { formatCodeForDisplay } from "@/lib/core/identifier";
import { MASK } from "./helpers";

// Masked access-code cell: Reveal/Mint · Copy · Hide · Re-mint. Raw codes are
// fetched one at a time on demand — never in the roster list payload.

export default function CodeCell({ accountId, hasCode }: { accountId: string; hasCode: boolean }) {
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState(false);

  const call = async (path: "reveal" | "remint") => {
    if (
      path === "remint" &&
      !window.confirm(
        "Re-mint this student's access code? The old code (and any signed-in session using it) stops working immediately."
      )
    ) {
      return;
    }
    setBusy(true);
    setErr(false);
    try {
      const res = await fetch(`/api/admin/accounts/code/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: accountId }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
      if (!res.ok || !body?.ok || !body.code) throw new Error("failed");
      setCode(body.code);
    } catch {
      setErr(true);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — the code is visible to copy manually */
    }
  };

  return (
    <span className="admin-codecell">
      <code>{code ? formatCodeForDisplay(code) : hasCode ? MASK : "—"}</code>
      {code ? (
        <>
          <button type="button" className="btn btn-small" onClick={copy}>
            {copied ? "Copied ✓" : "Copy"}
          </button>
          <button type="button" className="btn btn-small" onClick={() => setCode(null)}>
            Hide
          </button>
        </>
      ) : (
        <button
          type="button"
          className="btn btn-small"
          onClick={() => void call("reveal")}
          disabled={busy}
        >
          {busy ? "…" : err ? "Retry" : hasCode ? "Reveal" : "Mint"}
        </button>
      )}
      <button
        type="button"
        className="btn btn-small admin-remint"
        onClick={() => void call("remint")}
        disabled={busy}
        title="Replace with a fresh code (old one stops working)"
      >
        Re-mint
      </button>
    </span>
  );
}
