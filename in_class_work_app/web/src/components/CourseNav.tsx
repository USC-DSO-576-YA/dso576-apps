"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { COURSE_APPS, type CourseAppKey } from "@/lib/courseApps";
import { maskCode } from "@/lib/maskCode";

// The ONE unified top bar, shared (hand-synced) across all three DSO-576 apps so
// the suite reads as a single app with three tabs. Every app renders the same
// thing: brand · app tabs · the student's masked access code (reveal/copy) · Sign
// out. Only the *source* of the code + the logout differ per app; the markup and
// classes are identical.
//
// IN-CLASS specifics: the student authenticates with the shared access code. The
// masked code comes from the local cache for an instant paint, then GET /api/my-code
// reconciles it — that route fetches the raw code server-to-server from the quiz
// app (which owns access_codes), so the code shows even after a cross-app SSO
// hand-off, exactly like the quiz app. Tabs to an SSO-capable target mint a ~60s
// student hand-off so switching apps never signs you out. "Sign out" clears the
// session. ADMIN mode (path /admin) keeps the admin hand-off + Log out.
const CODE_KEY = "icw_code";
const LINKY: React.CSSProperties = {
  font: "inherit",
  cursor: "pointer",
  background: "none",
  border: "none",
  color: "inherit",
};

export default function CourseNav({ current }: { current: CourseAppKey }) {
  const pathname = usePathname();
  const adminMode = pathname?.startsWith("/admin") ?? false;

  const [code, setCode] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (adminMode) return;
    let alive = true;
    const refresh = () => {
      try {
        const c = localStorage.getItem(CODE_KEY);
        if (c) setCode(c); // instant paint from cache
      } catch {
        /* ignore */
      }
      fetch("/api/my-code", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { authed?: boolean; code?: string | null } | null) => {
          if (!alive || !d) return;
          setSignedIn(Boolean(d.authed));
          if (d.authed && d.code) {
            setCode(d.code);
            try { localStorage.setItem(CODE_KEY, d.code); } catch { /* ignore */ }
          } else if (!d.authed) {
            setCode(null);
            try { localStorage.removeItem(CODE_KEY); } catch { /* ignore */ }
          }
        })
        .catch(() => {});
    };
    refresh();
    // Re-check when the student signs in/out in this tab (custom event) or another
    // tab (storage), so the code appears immediately without a manual reload.
    const onStorage = (e: StorageEvent) => { if (e.key === CODE_KEY) refresh(); };
    window.addEventListener("dso576:session", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      alive = false;
      window.removeEventListener("dso576:session", refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [adminMode]);

  const go = async (e: React.MouseEvent, href: string, sso: boolean) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const base = href.replace(/\/+$/, "");
    if (adminMode) {
      e.preventDefault();
      try {
        const res = await fetch("/api/admin/handoff", { cache: "no-store" });
        if (res.ok) {
          const body = (await res.json()) as { token?: string };
          if (body.token) { window.location.href = `${base}/admin/sso?sso=${encodeURIComponent(body.token)}`; return; }
        }
      } catch { /* fall through */ }
      window.location.href = `${base}/admin`;
      return;
    }
    if (!sso) return;
    e.preventDefault();
    try {
      const res = await fetch("/api/handoff", { cache: "no-store" });
      if (res.ok) {
        const body = (await res.json()) as { token?: string };
        if (body.token) { window.location.href = `${base}/sso?sso=${encodeURIComponent(body.token)}`; return; }
      }
    } catch { /* fall through */ }
    window.location.href = href;
  };

  const adminLogout = async () => {
    try { await fetch("/api/admin/logout", { method: "POST" }); } finally { window.location.reload(); }
  };

  const signOut = async () => {
    try { await fetch("/api/login", { method: "DELETE" }); } catch { /* ignore */ }
    try { localStorage.removeItem(CODE_KEY); } catch { /* ignore */ }
    window.location.reload();
  };

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { setRevealed(true); }
  };

  return (
    <nav className="course-nav" aria-label="Course apps">
      <span className="brand">USC DSO 576{adminMode ? " · Admin" : ""}</span>
      <div className="links">
        {COURSE_APPS.map((app) =>
          app.key === current ? (
            <span key={app.key} className="current" aria-current="page">
              {app.label}
            </span>
          ) : (
            <a
              key={app.key}
              href={adminMode ? `${app.href.replace(/\/+$/, "")}/admin` : app.href}
              onClick={(e) => go(e, app.href, app.sso)}
            >
              {app.label}
            </a>
          )
        )}
        {adminMode && (
          <button type="button" style={{ ...LINKY, textDecoration: "underline", opacity: 0.85 }} onClick={adminLogout}>
            Log out
          </button>
        )}
      </div>

      {!adminMode && (code || signedIn) && (
        <div className="nav-session">
          {code && (
            <span className="nav-code" aria-label="Your access code">
              <span className="nav-code-label">Code</span>
              <code className="nav-code-value">{revealed ? code : maskCode(code)}</code>
              <button
                type="button"
                className="nav-code-btn"
                onClick={() => setRevealed((r) => !r)}
                aria-pressed={revealed}
              >
                {revealed ? "Hide" : "Show"}
              </button>
              <button type="button" className="nav-code-btn copy" onClick={copy}>
                {copied ? "Copied ✓" : "Copy"}
              </button>
            </span>
          )}
          {signedIn && (
            <button type="button" className="nav-signout" onClick={signOut}>
              Sign out
            </button>
          )}
        </div>
      )}
    </nav>
  );
}
