"use client";

import { usePathname } from "next/navigation";
import { COURSE_APPS, type CourseAppKey } from "@/content/site";

// Cross-app top nav. In NORMAL mode the setup site has no student session, so the
// cross-app links are plain navigations. In ADMIN mode (path starts with /admin)
// the SAME top buttons switch between the three apps' ADMIN views: mint an admin
// hand-off token (GET /api/admin/handoff) → `<target>/admin/sso?sso=…` so the admin
// lands signed-in on the other app's admin. Plus a Log out button.
const LOGOUT_STYLE: React.CSSProperties = {
  font: "inherit",
  cursor: "pointer",
  background: "none",
  border: "none",
  color: "inherit",
  textDecoration: "underline",
  opacity: 0.85,
};

export default function CourseNav({ current }: { current: CourseAppKey }) {
  const pathname = usePathname();
  const adminMode = pathname?.startsWith("/admin") ?? false;

  const go = async (e: React.MouseEvent, href: string) => {
    if (!adminMode) return; // normal mode: plain link (no student session here)
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const base = href.replace(/\/+$/, "");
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
  };

  const logout = async () => {
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      window.location.reload();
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
              onClick={(e) => go(e, app.href)}
            >
              {app.label}
            </a>
          )
        )}
        {adminMode && (
          <button type="button" style={LOGOUT_STYLE} onClick={logout}>
            Log out
          </button>
        )}
      </div>
    </nav>
  );
}
