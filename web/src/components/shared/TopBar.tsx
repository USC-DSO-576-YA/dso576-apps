"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import PreviewBanner from "./PreviewBanner";
import { useAccountAuth } from "./useAccountAuth";

// The ONE top bar (plan §3 + /me split): brand · Quiz / Class / HW / Setup /
// Me tabs · a "Logged in" menu (section label + Sign out). Signed out: a
// Sign in button. Neither the HANDLE nor the ACCESS CODE ever renders here
// (Peng, 2026-07-27): both are shoulder-surf-sensitive, and the app shows
// students neither identifier on ANY surface — the handle is instructor-side
// only (admin console) and the code lives in the student's USC email.
// The session cookie is the ONLY session state — no localStorage code caches.

const TABS: { label: string; href: string }[] = [
  { label: "Setup", href: "/setup" },
  { label: "HW", href: "/hw" },
  { label: "Class", href: "/class" },
  { label: "Quiz", href: "/quiz" },
  { label: "Me", href: "/me" },
];

export default function TopBar() {
  const pathname = usePathname();
  const { identity, sectionLabel, activeQuiz, retry: recheckAuth } = useAccountAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Re-check the session on every navigation (sign-in/out happens on other
  // pages); the hook already fetched once on mount.
  const firstNav = useRef(true);
  useEffect(() => {
    if (firstNav.current) {
      firstNav.current = false;
      return;
    }
    void recheckAuth();
  }, [pathname, recheckAuth]);

  // …and immediately when a SignInCard on the current page signs the student
  // in (it dispatches this event) — otherwise the bar shows "Sign in" until
  // the next navigation/reload.
  useEffect(() => {
    const onAuthChanged = () => void recheckAuth();
    window.addEventListener("dso:auth-changed", onAuthChanged);
    return () => window.removeEventListener("dso:auth-changed", onAuthChanged);
  }, [recheckAuth]);

  // Close the menu on outside click / Escape; drop the fetched code with it.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const signOut = async () => {
    try {
      await fetch("/api/auth/login", { method: "DELETE" });
    } catch {
      /* ignore */
    }
    window.location.assign("/");
  };

  // The PREVIEW banner shows on every student page while the session cookie
  // belongs to a preview student — but never over the admin console itself.
  const showPreviewBanner =
    identity?.is_preview === true && !pathname?.startsWith("/admin");

  return (
    <>
      {showPreviewBanner && (
        <PreviewBanner
          sectionLabel={sectionLabel}
          quizNumber={activeQuiz?.quiz_number ?? null}
        />
      )}
      <nav className="topbar" aria-label="Course">
      <a className="brand" href="/">
        <span className="dot" aria-hidden="true">
          ●
        </span>
        USC DSO 576
      </a>
      <div className="tabs">
        {TABS.map((t) => (
          <a
            key={t.href}
            href={t.href}
            aria-current={
              pathname === t.href || pathname?.startsWith(`${t.href}/`)
                ? "page"
                : undefined
            }
          >
            {t.label}
          </a>
        ))}
      </div>
      <div className="session" ref={menuRef}>
        {identity ? (
          <>
            <button
              type="button"
              className="whoami"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <span className="who-label">Logged in</span>
              <span className="caret" aria-hidden="true">
                ▾
              </span>
            </button>
            {menuOpen && (
              /* Plain labelled popover — NOT role="menu" (that ARIA pattern
                 demands menuitem roving focus we don't implement; ordinary
                 links/buttons are the simpler correct semantics). */
              <div className="menu" role="group" aria-label="Account">
                <div className="menu-head">
                  {sectionLabel && <div className="menu-section">{sectionLabel}</div>}
                </div>
                <button type="button" className="menu-item" onClick={signOut}>
                  Sign out
                </button>
              </div>
            )}
          </>
        ) : (
          <a className="signin-btn" href="/">
            Sign in
          </a>
        )}
      </div>
      </nav>
    </>
  );
}
