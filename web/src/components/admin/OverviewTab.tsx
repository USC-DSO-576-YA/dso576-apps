"use client";

import { useEffect, useState } from "react";
import { useApiGet } from "@/components/shared/useApiGet";
import { formatWhen } from "@/components/shared/format";

// The admin Overview tab (plan §6): headline counts (students · sections with
// their current quiz · sessions today), the
// CHECK-INS FEED (latest check-in per student, newest first, scope-filtered,
// struggling highlighted), the OPS-HEALTH card (advance-sections heartbeat,
// last quiz changes, schedule-unresolvable warning — a dead cron or missed
// advance was invisible before), and pointer cards into the working tabs.

interface OverviewSection {
  id: string;
  label: string;
  instructor_name: string | null;
  current_quiz: number | null;
  account_count: number;
}

interface FeedRow {
  account_id: string;
  handle: string; // pseudonymous public name (no identity — plan §2.6)
  section_id: string | null;
  status: string;
  message: string | null;
  created_on: string; // Pacific DATE — no time-of-day
}

interface OpsCron {
  name: string;
  last_success_at: string | null;
  last_status: string | null;
  detail: string | null;
}

interface OpsChange {
  section_id: string | null;
  section_label: string | null;
  from_quiz: number | null;
  to_quiz: number | null;
  trigger: string | null;
  actor: string | null;
  created_at: string;
}

interface Ops {
  cron: OpsCron | null;
  changes: OpsChange[];
  unresolvable: string[];
}

interface Overview {
  ok?: boolean;
  accounts_total: number;
  sessions_today: number;
  live_now: number;
  sections: OverviewSection[];
  checkins: FeedRow[];
  ops: Ops;
}

// Red when the backstop cron has errored, never reported, or missed >36h
// (class-aligned daily fires — anything past a day-and-a-half is dead).
const CRON_STALE_MS = 36 * 3_600_000;

function cronUnhealthy(cron: OpsCron | null): boolean {
  if (!cron || cron.last_status === "error" || !cron.last_success_at) return true;
  return Date.now() - Date.parse(cron.last_success_at) > CRON_STALE_MS;
}

function fmtWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      timeZone: "America/Los_Angeles",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

// The signed-out landing toggle (plan §4.8, Peng 2026-07-27). A benign GLOBAL
// knob — any admin scope may set it (the route enforces that). Three options;
// the enum is validated server-side (core/settings.isLandingMode), so the
// labels here are a UI concern only.
const LANDING_OPTIONS: { value: "auto" | "setup" | "hw"; label: string; hint: string }[] = [
  { value: "auto", label: "Auto", hint: "Setup in week 1, then Homework" },
  { value: "setup", label: "Setup", hint: "Always the setup guide" },
  { value: "hw", label: "Homework", hint: "Always the weekly hub" },
];

function LandingControl() {
  const [mode, setMode] = useState<"auto" | "setup" | "hw" | null>(null);
  const [autoTo, setAutoTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/settings/landing", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; mode?: string; auto_resolves_to?: string } | null) => {
        if (!alive || !d?.ok) return;
        setMode((d.mode as "auto" | "setup" | "hw") ?? "auto");
        setAutoTo(d.auto_resolves_to ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const choose = async (value: "auto" | "setup" | "hw") => {
    if (busy || value === mode) return;
    setBusy(true);
    try {
      const r = await fetch("/api/admin/settings/landing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: value }),
      });
      const d = (await r.json().catch(() => null)) as {
        ok?: boolean;
        mode?: string;
        auto_resolves_to?: string;
      } | null;
      if (r.ok && d?.ok) {
        setMode((d.mode as "auto" | "setup" | "hw") ?? value);
        setAutoTo(d.auto_resolves_to ?? autoTo);
      }
    } catch {
      /* leave the current selection */
    } finally {
      setBusy(false);
    }
  };

  const autoLabel = autoTo === "/setup" ? "Setup" : autoTo === "/hw" ? "Homework" : "…";

  return (
    <div className="card admin-landing">
      <h2>Landing page (signed out)</h2>
      <p className="muted small">
        Where a signed-out visitor lands at <code>/</code>. Signed-in students and
        instructors are unaffected.
      </p>
      <div className="admin-seg" role="group" aria-label="Signed-out landing page">
        {LANDING_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={`admin-seg-btn${mode === opt.value ? " active" : ""}`}
            aria-pressed={mode === opt.value}
            disabled={busy || mode === null}
            onClick={() => void choose(opt.value)}
            title={opt.hint}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <p className="muted small">
        {mode === null
          ? "Loading…"
          : mode === "auto"
          ? `Auto → today it sends visitors to ${autoLabel}.`
          : `Forced: every signed-out visitor goes to ${
              mode === "setup" ? "Setup" : "Homework"
            }.`}
      </p>
    </div>
  );
}

function statusMeta(status: string): { label: string; cls: string } {
  switch (status) {
    case "struggling":
      return { label: "Struggling", cls: "feed-struggling" };
    case "getting_by":
      return { label: "Getting by", cls: "feed-getting-by" };
    default:
      return { label: "Going well", cls: "feed-going-well" };
  }
}

export default function OverviewTab({
  onGoTo,
}: {
  onGoTo: (tab: "Live Class" | "Accounts" | "Quizzes") => void;
}) {
  const { data, error, retry } = useApiGet<Overview>("/api/admin/overview");

  if (error) return <p className="admin-error">Error: {error.code}</p>;
  if (!data)
    return (
      <p className="muted" role="status">
        Loading overview…
      </p>
    );

  const strugglingCount = data.checkins.filter((c) => c.status === "struggling").length;

  return (
    <div className="admin-overview">
      <div className="admin-stat-row">
        <div className="card admin-stat">
          <div className="admin-stat-num">{data.accounts_total}</div>
          <div className="admin-stat-label">students in scope</div>
        </div>
        <div className="card admin-stat">
          <div className="admin-stat-num">{data.sections.length}</div>
          <div className="admin-stat-label">sections</div>
        </div>
        <div className="card admin-stat">
          <div className="admin-stat-num">{data.sessions_today}</div>
          <div className="admin-stat-label">
            class sessions today{data.live_now > 0 ? ` · ${data.live_now} open` : ""}
          </div>
        </div>
        <div className="card admin-stat">
          <div className="admin-stat-num">{strugglingCount}</div>
          <div className="admin-stat-label">checked in struggling</div>
        </div>
      </div>

      <div className="card admin-spread">
        <h2>Sections</h2>
        <button type="button" className="btn btn-small" onClick={() => void retry()}>
          Refresh
        </button>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Section</th>
              <th>Instructor</th>
              <th>Students</th>
              <th>Current quiz</th>
            </tr>
          </thead>
          <tbody>
            {data.sections.map((s) => (
              <tr key={s.id}>
                <td>{s.label}</td>
                <td className="small">{s.instructor_name ?? "—"}</td>
                <td>{s.account_count}</td>
                <td>{s.current_quiz === null ? "—" : `Quiz ${s.current_quiz}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <LandingControl />

      {data.ops && (
      <div className="card">
        <h2>Ops health</h2>
        {data.ops.unresolvable.length > 0 && (
          <p className="admin-error small" role="alert">
            ⚠ Never auto-advances (schedule unresolvable):{" "}
            {data.ops.unresolvable.join(", ")} — fix the meeting time or schedule in the
            Quizzes tab.
          </p>
        )}
        <p className={cronUnhealthy(data.ops.cron) ? "admin-error small" : "small"}>
          advance-sections cron:{" "}
          {data.ops.cron ? (
            <>
              {data.ops.cron.last_status ?? "?"} — last success{" "}
              {data.ops.cron.last_success_at ? fmtWhen(data.ops.cron.last_success_at) : "never"}
              {data.ops.cron.detail ? ` (${data.ops.cron.detail})` : ""}
            </>
          ) : (
            "no heartbeat yet"
          )}
          {cronUnhealthy(data.ops.cron) && " — check the Vercel logs"}
        </p>
        <p className="muted small">
          The cron is only the backstop — a behind-schedule section also self-heals when a
          student opens the quiz.
        </p>
        {data.ops.changes.length === 0 ? (
          <p className="muted small">No quiz changes logged yet.</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Section</th>
                  <th>Quiz</th>
                  <th>Trigger</th>
                </tr>
              </thead>
              <tbody>
                {data.ops.changes.map((c, i) => (
                  <tr key={`${c.created_at}-${i}`}>
                    <td className="small">{fmtWhen(c.created_at)}</td>
                    <td className="small">{c.section_label ?? "—"}</td>
                    <td className="small">
                      {c.from_quiz ?? "—"} → {c.to_quiz ?? "—"}
                    </td>
                    <td className="small">
                      {c.trigger ?? "—"}
                      {c.actor ? <span className="muted"> · {c.actor}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      <div className="card">
        <h2>Check-ins</h2>
        <p className="muted small">
          Latest check-in per student, newest first. Full history is in each student&apos;s
          dossier.
        </p>
        {data.checkins.length === 0 ? (
          <p className="muted">No check-ins yet.</p>
        ) : (
          <ul className="admin-feed">
            {data.checkins.map((c) => {
              const meta = statusMeta(c.status);
              return (
                <li
                  key={c.account_id}
                  className={`admin-feed-item ${meta.cls}${
                    c.status === "struggling" ? " highlight" : ""
                  }`}
                >
                  <span className={`admin-dot dot-${c.status.replace(/_/g, "-")}`}>●</span>
                  <div className="admin-feed-main">
                    <a href={`/admin/account/${c.account_id}`} className="admin-student-link">
                      {c.handle}
                    </a>{" "}
                    <span className="admin-feed-status">{meta.label}</span>
                    {c.message && <div className="admin-feed-msg">“{c.message}”</div>}
                  </div>
                  {/* created_on is a Pacific DATE (no time-of-day) — date-only render. */}
                  <span className="admin-feed-when muted small">{formatWhen(c.created_on)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="admin-pointer-row">
        <button type="button" className="card admin-pointer" onClick={() => onGoTo("Accounts")}>
          <strong>Accounts →</strong>
          <span className="muted small">
            participation columns, codes, CSV export
          </span>
        </button>
        <button type="button" className="card admin-pointer" onClick={() => onGoTo("Live Class")}>
          <strong>Live Class →</strong>
          <span className="muted small">open a question, monitor, session CSVs</span>
        </button>
        <button type="button" className="card admin-pointer" onClick={() => onGoTo("Quizzes")}>
          <strong>Quizzes →</strong>
          <span className="muted small">current vs schedule, set overrides</span>
        </button>
      </div>
    </div>
  );
}
