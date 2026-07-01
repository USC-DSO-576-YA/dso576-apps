"use client";

import { COURSE_APPS, type CourseAppKey } from "@/lib/courseApps";

// Cross-app nav. For a logged-in student, a cross-app link click mints a fresh
// ~60s SSO hand-off token (GET /api/handoff) and navigates to
// `<targetApp>/sso?sso=<token>` so the target app auto-signs them in (plan §3.4).
// On any failure it falls back to a plain navigation (the student re-enters code).
export default function CourseNav({ current }: { current: CourseAppKey }) {
  const go = async (e: React.MouseEvent, href: string) => {
    // Let modifier / middle clicks keep their native "open in new tab" behavior.
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const base = href.replace(/\/+$/, "");
    try {
      const res = await fetch("/api/handoff", { cache: "no-store" });
      if (res.ok) {
        const body = (await res.json()) as { token?: string };
        if (body.token) {
          window.location.href = `${base}/sso?sso=${encodeURIComponent(body.token)}`;
          return;
        }
      }
    } catch {
      /* fall through to a plain navigation */
    }
    window.location.href = href;
  };

  return (
    <nav className="course-nav" aria-label="Course apps">
      <span className="brand">USC DSO 576</span>
      <div className="links">
        {COURSE_APPS.map((app) =>
          app.key === current ? (
            <span key={app.key} className="current" aria-current="page">
              {app.label}
            </span>
          ) : (
            <a key={app.key} href={app.href} onClick={(e) => go(e, app.href)}>
              {app.label}
            </a>
          )
        )}
      </div>
    </nav>
  );
}
