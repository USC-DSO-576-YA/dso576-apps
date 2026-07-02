"use client";

import { useState } from "react";
import { COURSE_APPS } from "@/content/site";

// Cross-app admin nav for the admin toolbar. "Toggle" to another app's admin
// WITHOUT re-logging-in: we mint a short-lived admin hand-off token here (signed
// with the shared SESSION_SECRET) and open the target app's /admin/sso consumer,
// which verifies it and sets that app's own admin cookie. Plus a Logout button.
// `current` marks which app this nav is rendered in, so it's omitted from links.

const CURRENT: string = "setup";

export function AdminNav() {
  const [busy, setBusy] = useState<string | null>(null);
  const others = COURSE_APPS.filter((a) => a.key !== CURRENT);

  const openAdmin = async (href: string, key: string) => {
    setBusy(key);
    try {
      const res = await fetch("/api/admin/handoff", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.token) {
        window.location.href = `${href}/admin/sso?sso=${encodeURIComponent(data.token)}`;
      } else {
        // No token (shouldn't happen while authed) — fall back to a plain link.
        window.location.href = `${href}/admin`;
      }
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
    <span className="admin-nav">
      {others.map((a) => (
        <button
          key={a.key}
          className="btn"
          onClick={() => openAdmin(a.href, a.key)}
          disabled={busy !== null}
          title={`Open the ${a.label} admin`}
        >
          {busy === a.key ? "…" : `${a.label} admin →`}
        </button>
      ))}
      <button className="btn btn-danger" onClick={logout} disabled={busy !== null}>
        {busy === "logout" ? "…" : "Log out"}
      </button>
    </span>
  );
}
