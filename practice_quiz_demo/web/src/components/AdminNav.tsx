"use client";

import { useState } from "react";
import { COURSE_APPS } from "@/lib/courseApps";

// Cross-app admin nav: "toggle" to another app's admin WITHOUT re-logging-in by
// minting a short-lived admin hand-off token here (signed with the shared
// SESSION_SECRET) and opening the target app's /admin/sso consumer, which sets
// that app's own admin cookie. Plus a Logout button. `CURRENT` = this app's key.

const CURRENT = "practice";

const wrap: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", margin: "10px 0 0" };
const btn: React.CSSProperties = {
  font: "inherit",
  fontSize: 13,
  fontWeight: 600,
  padding: "6px 11px",
  borderRadius: 8,
  border: "1px solid rgba(0,0,0,0.18)",
  background: "#fff",
  cursor: "pointer",
};

export default function AdminNav() {
  const [busy, setBusy] = useState<string | null>(null);
  const others = COURSE_APPS.filter((a) => a.key !== CURRENT);

  const openAdmin = async (href: string, key: string) => {
    setBusy(key);
    try {
      const res = await fetch("/api/admin/handoff", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      window.location.href = data?.token
        ? `${href}/admin/sso?sso=${encodeURIComponent(data.token)}`
        : `${href}/admin`;
    } finally {
      setBusy(null);
    }
  };

  const logout = async () => {
    setBusy("logout");
    try {
      await fetch("/api/admin/logout", { method: "POST" });
      window.location.reload();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={wrap}>
      {others.map((a) => (
        <button key={a.key} style={btn} onClick={() => openAdmin(a.href, a.key)} disabled={busy !== null}>
          {busy === a.key ? "…" : `${a.label} admin →`}
        </button>
      ))}
      <button style={{ ...btn, color: "#c0392b" }} onClick={logout} disabled={busy !== null}>
        {busy === "logout" ? "…" : "Log out"}
      </button>
    </div>
  );
}
