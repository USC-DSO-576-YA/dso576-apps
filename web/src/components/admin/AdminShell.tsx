"use client";

import { useEffect, useState } from "react";
import AdminHomework from "./AdminHomework";
import LiveClassTab from "./LiveClassTab";
import OverviewTab from "./OverviewTab";
import PreviewBar from "./PreviewBar";
import QuestionsTab from "./QuestionsTab";
import QuizzesTab from "./QuizzesTab";
import AccountsTab from "./AccountsTab";

// The admin console shell (plan §6): login card → six-tab bar, all live.
// Live Class is the DEFAULT tab (phase 7a); Roster and Overview landed in
// phase 7b.

const TABS = [
  "Live Class",
  "Questions",
  "Quizzes",
  "Homework",
  "Accounts",
  "Overview",
] as const;
type Tab = (typeof TABS)[number];

const tabDomId = (t: Tab) => `admin-tab-${t.toLowerCase().replace(/\s+/g, "-")}`;
// ONE static panel id: only the ACTIVE panel is ever rendered, so per-tab
// panel ids would leave every unselected tab's aria-controls pointing at a
// nonexistent element.
const PANEL_ID = "admin-panel";

type AuthState = { status: "loading" } | { status: "login" } | { status: "in"; scope: string };

export default function AdminShell() {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  const [tab, setTab] = useState<Tab>("Live Class");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/admin/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; scope?: string } | null) => {
        if (!alive) return;
        setAuth(d?.ok && d.scope ? { status: "in", scope: d.scope } : { status: "login" });
      })
      .catch(() => {
        if (alive) setAuth({ status: "login" });
      });
    return () => {
      alive = false;
    };
  }, []);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setLoginError(null);
    try {
      const res = await fetch("/api/auth/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const d = (await res.json().catch(() => null)) as {
        ok?: boolean;
        scope?: string;
        error?: string;
      } | null;
      if (res.ok && d?.ok && d.scope) {
        setPassword("");
        setAuth({ status: "in", scope: d.scope });
      } else if (d?.error === "rate_limited") {
        setLoginError("Too many attempts — wait a minute and try again.");
      } else {
        setLoginError("Wrong username or password.");
      }
    } catch {
      setLoginError("Network problem — try again.");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    try {
      await fetch("/api/auth/admin/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    setAuth({ status: "login" });
  };

  if (auth.status === "loading") {
    return (
      <p className="sr-only" role="status">
        Loading…
      </p>
    );
  }

  if (auth.status === "login") {
    return (
      <div className="card admin-login">
        <h1>Instructor sign-in</h1>
        <p className="sub">
          Username <code>admin</code>, <code>ps</code> or <code>ya</code> plus the matching
          password.
        </p>
        <form onSubmit={login}>
          <label>
            Username
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              placeholder="admin"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          {loginError && <p className="error">{loginError}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <h1>Admin console</h1>
        <div className="admin-who">
          <span>
            Scope: <code>{auth.scope}</code>
          </span>
          <button type="button" className="btn-link" onClick={logout}>
            Sign out
          </button>
        </div>
      </div>

      {/* Preview-as-student control — above the tabs, visible on every tab. */}
      <PreviewBar scope={auth.scope} />

      {/* ARIA tabs pattern: roving tabindex + Left/Right arrows move and
          focus the neighbouring tab; each tab points at the shared panel.
          The projector link sits BESIDE the tablist (it's a page, not a tab —
          and a link inside role=tablist would break the ARIA pattern). */}
      <div className="admin-tabs-row">
      <div
        className="admin-tabs"
        role="tablist"
        aria-label="Admin sections"
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const i = TABS.indexOf(tab);
          const next =
            TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
          setTab(next);
          document.getElementById(tabDomId(next))?.focus();
        }}
      >
        {TABS.map((t) => (
          <button
            key={t}
            id={tabDomId(t)}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls={PANEL_ID}
            tabIndex={tab === t ? 0 : -1}
            className={tab === t ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <a
        className="admin-projector-link"
        href="/admin/projector"
        target="_blank"
        rel="noreferrer"
        title="Anonymous full-screen view of the live question, for the projected screen"
      >
        Projector ↗
      </a>
      </div>

      <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabDomId(tab)}>
        {tab === "Live Class" ? (
          <LiveClassTab scope={auth.scope} />
        ) : tab === "Questions" ? (
          <QuestionsTab />
        ) : tab === "Quizzes" ? (
          <QuizzesTab scope={auth.scope} />
        ) : tab === "Homework" ? (
          <AdminHomework scope={auth.scope} />
        ) : tab === "Accounts" ? (
          <AccountsTab scope={auth.scope} />
        ) : (
          <OverviewTab onGoTo={setTab} />
        )}
      </div>
    </>
  );
}
