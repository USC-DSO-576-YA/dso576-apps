"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { COURSE_APPS, type CourseAppKey } from "@/content/site";
import { maskCode } from "@/lib/maskCode";
import { loadProfile, saveProfile, subscribeProfile } from "@/lib/profile";
import { openWithSso } from "@/lib/ssoLink";

// The ONE unified top bar, shared (hand-synced) across all three DSO-576 apps so
// the suite reads as a single app with three tabs. Every app renders the same
// thing: brand · app tabs · the student's masked access code (reveal/copy) · Sign
// out. Only the *source* of the code + the logout differ per app; the markup and
// classes are identical.
//
// SETUP specifics: there is no server session here — identity + code live in the
// local profile (written when the student links GitHub). "Sign out" clears it.
//
// ADMIN mode (path starts with /admin): the tabs switch between the three apps'
// ADMIN views via an admin hand-off token; the student code/sign-out are hidden
// and an admin Log out button is shown instead.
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
    const read = () => {
      const p = loadProfile();
      setCode(p?.code ?? null);
      setSignedIn(Boolean(p && p.email && p.github_username));
    };
    read();
    return subscribeProfile(read);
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
          if (body.token) {
            window.location.href = `${base}/admin/sso?sso=${encodeURIComponent(body.token)}`;
            return;
          }
        }
      } catch {
        /* fall through to a plain admin nav (target shows its login) */
      }
      window.location.href = `${base}/admin`;
      return;
    }

    // Normal (student) mode: setup has no session, but if we hold the student's
    // code, mint a hand-off so the tab signs them into the target app (no retype).
    if (!sso || !code) return; // plain link otherwise
    e.preventDefault();
    await openWithSso(href, code);
  };

  const adminLogout = async () => {
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      window.location.reload();
    }
  };

  const signOut = () => {
    saveProfile(null);
    setCode(null);
    setSignedIn(false);
    window.location.reload();
  };

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setRevealed(true);
    }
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
