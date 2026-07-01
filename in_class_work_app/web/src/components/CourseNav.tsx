"use client";

import { COURSE_APPS, type CourseAppKey } from "@/lib/courseApps";

// Cross-app nav. On a cross-app link click to an SSO-capable target we lazily mint
// a fresh hand-off token (GET /api/handoff) and navigate to
// `<targetApp>/sso?sso=<token>` — the target apps receive SSO at their `/sso` ROUTE,
// not their home — so the student is auto-signed into the target app (§3.4). Minting
// at click time (not render) guarantees the token is fresh within its ≤60s window.
// If the student isn't logged in (or the mint fails), we fall back to a plain
// navigation. Targets without a login (`sso: false`, e.g. the Setup site — it has
// no `/sso` route) are followed as plain links; appending `/sso?sso=…` there 404s.
export default function CourseNav({ current }: { current: CourseAppKey }) {
  const onCrossApp = (e: React.MouseEvent<HTMLAnchorElement>, href: string, sso: boolean) => {
    // Respect modifier-clicks / middle-click (open in new tab) — let the browser handle those.
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    // Non-SSO target (setup site): no token, no /sso — just follow the plain href.
    if (!sso) return;
    e.preventDefault();
    void (async () => {
      const base = href.replace(/\/+$/, "");
      let target = href;
      try {
        const res = await fetch("/api/handoff", { cache: "no-store" });
        if (res.ok) {
          const d = (await res.json()) as { token?: string };
          if (d.token) {
            target = `${base}/sso?sso=${encodeURIComponent(d.token)}`;
          }
        }
      } catch { /* fall back to a plain link */ }
      window.location.href = target;
    })();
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
            <a key={app.key} href={app.href} onClick={(e) => onCrossApp(e, app.href, app.sso)}>
              {app.label}
            </a>
          )
        )}
      </div>
    </nav>
  );
}
