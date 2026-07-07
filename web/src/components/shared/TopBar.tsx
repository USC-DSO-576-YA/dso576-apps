"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { maskCode } from "@/lib/core/maskCode";
import PreviewBanner from "./PreviewBanner";

// The ONE top bar (plan §3 + Peng's 2026-07-06 /me split): brand · Quiz /
// Class / HW / Setup / Me tabs · a "Logged in as <email>" menu (name +
// section, "Edit profile" → /profile, fully-masked access code with
// [Show]/[Copy], Sign out). Signed out: a Sign in button.
//
// The session cookie is the ONLY session state — no localStorage code caches.
// The raw code is fetched on demand (GET /api/auth/my-code) when the student
// clicks Show/Copy, and lives only in transient component state.

interface MeResponse {
  ok?: boolean;
  identity?: {
    name: string;
    email: string | null;
    section_id: string | null;
    is_preview?: boolean;
  };
  section_label?: string | null;
  active_quiz?: { quiz_number: number; heading: string } | null;
}

const TABS: { label: string; href: string }[] = [
  { label: "Quiz", href: "/quiz" },
  { label: "Class", href: "/class" },
  { label: "HW", href: "/hw" },
  { label: "Setup", href: "/setup" },
  { label: "Me", href: "/me" },
];

// Mask length shown before the real code has been fetched.
const MASK_PLACEHOLDER = maskCode("XXXXXXXX");

export default function TopBar() {
  const pathname = usePathname();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null); // transient only
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: MeResponse | null) => {
        if (alive) setMe(d && d.ok ? d : null);
      })
      .catch(() => {
        if (alive) setMe(null);
      });
    return () => {
      alive = false;
    };
  }, [pathname]);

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

  useEffect(() => {
    if (!menuOpen) {
      setRevealed(false);
      setCopied(false);
      setCode(null); // never keep the raw code around once the menu closes
    }
  }, [menuOpen]);

  const fetchCode = useCallback(async (): Promise<string | null> => {
    if (code) return code;
    try {
      const r = await fetch("/api/auth/my-code", { cache: "no-store" });
      if (!r.ok) return null;
      const d = (await r.json()) as { code?: string | null };
      if (d.code) {
        setCode(d.code);
        return d.code;
      }
    } catch {
      /* ignore */
    }
    return null;
  }, [code]);

  const onShow = async () => {
    if (revealed) {
      setRevealed(false);
      return;
    }
    const c = await fetchCode();
    if (c) setRevealed(true);
  };

  const onCopy = async () => {
    const c = await fetchCode();
    if (!c) return;
    try {
      await navigator.clipboard.writeText(c);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setRevealed(true); // clipboard blocked: at least show it
    }
  };

  const signOut = async () => {
    try {
      await fetch("/api/auth/login", { method: "DELETE" });
    } catch {
      /* ignore */
    }
    window.location.assign("/");
  };

  const identity = me?.identity ?? null;
  const whoLabel = identity ? identity.email ?? identity.name : null;
  // The PREVIEW banner shows on every student page while the session cookie
  // belongs to a preview student — but never over the admin console itself.
  const showPreviewBanner =
    identity?.is_preview === true && !pathname?.startsWith("/admin");

  return (
    <>
      {showPreviewBanner && (
        <PreviewBanner
          sectionLabel={me?.section_label ?? null}
          quizNumber={me?.active_quiz?.quiz_number ?? null}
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
              <span className="who-label">Logged in as {whoLabel}</span>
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
                  <div className="menu-name">{identity.name}</div>
                  {me?.section_label && (
                    <div className="menu-section">{me.section_label}</div>
                  )}
                </div>
                <a className="menu-item" href="/profile">
                  Edit profile
                </a>
                <div className="menu-code">
                  <span className="code-label">Access code</span>
                  <code aria-label={revealed ? "Your access code" : "Access code hidden"}>
                    {revealed && code ? code : MASK_PLACEHOLDER}
                  </code>
                  <button
                    type="button"
                    className="code-btn"
                    onClick={onShow}
                    aria-pressed={revealed}
                    title="Reveal your access code (fetched securely on demand)"
                  >
                    {revealed ? "Hide" : "Show"}
                  </button>
                  <button
                    type="button"
                    className="code-btn"
                    onClick={onCopy}
                    title="Copy your access code to the clipboard"
                  >
                    {copied ? "Copied ✓" : "Copy"}
                  </button>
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
