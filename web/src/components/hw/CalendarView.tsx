"use client";

import { useCallback, useEffect, useState } from "react";
import SignInCard from "@/components/shared/SignInCard";
import { isCurrentWeek } from "@/lib/hw/currentWeek";

// /calendar client (plan §3): the student's own section's table — Unit ·
// Session · Date · Quiz & What's Due. Unit rows are visually GROUPED like the
// syllabus PDF's merged cells: the first row of each unit carries a rowSpan
// unit cell. The current week (matched by parsing date_text against today,
// lib/hw/currentWeek) is highlighted. On phones the unit cell turns into a
// narrow vertical strip and cells wrap — the page NEVER scrolls horizontally.

interface CalendarRow {
  sort_order: number;
  session_label: string;
  date_text: string;
  unit: string;
  note: string;
}

type AuthState = "loading" | "signin" | "authed";

export function CalendarHeader({ syllabusUrl }: { syllabusUrl: string | null }) {
  return (
    <div className="hw-head">
      <h1>Calendar</h1>
      <div className="hw-head-links">
        {syllabusUrl && (
          <a
            className="hw-calendar-link"
            href={syllabusUrl}
            target="_blank"
            rel="noreferrer"
          >
            Course syllabus <span aria-hidden="true">&nearr;</span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        <a className="hw-calendar-link" href="/hw">
          &larr; This week&rsquo;s homework
        </a>
      </div>
    </div>
  );
}

/** Consecutive same-unit runs → rowSpan sizes for the merged-cell look. */
function unitSpans(rows: CalendarRow[]): Map<number, number> {
  const spans = new Map<number, number>(); // index of a run's FIRST row → length
  let start = 0;
  for (let i = 1; i <= rows.length; i++) {
    if (i === rows.length || rows[i].unit !== rows[start].unit) {
      spans.set(start, i - start);
      start = i;
    }
  }
  return spans;
}

export default function CalendarView() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [rows, setRows] = useState<CalendarRow[]>([]);
  const [sectionLabel, setSectionLabel] = useState<string | null>(null);
  const [syllabusUrl, setSyllabusUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/calendar", { cache: "no-store" });
      if (res.status === 401) {
        setAuth("signin");
        return;
      }
      if (!res.ok) throw new Error(`calendar ${res.status}`);
      const d = (await res.json()) as {
        rows?: CalendarRow[];
        section_label?: string | null;
        syllabus_url?: string | null;
      };
      setAuth("authed");
      setRows(d.rows ?? []);
      setSectionLabel(d.section_label ?? null);
      setSyllabusUrl(d.syllabus_url ?? null);
      setLoaded(true);
    } catch {
      setError("Couldn't load the calendar — check your connection and reload.");
      setAuth("authed");
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (auth === "loading") {
    return (
      <p className="sr-only" role="status">
        Loading…
      </p>
    );
  }

  if (auth === "signin") {
    return (
      <>
        <h1>Calendar</h1>
        <p className="lede">Sign in to see your section&rsquo;s schedule.</p>
        <SignInCard onSignedIn={() => void load()} />
      </>
    );
  }

  const spans = unitSpans(rows);
  const today = new Date();

  return (
    <>
      <CalendarHeader syllabusUrl={syllabusUrl} />
      {sectionLabel && <p className="lede cal-section">{sectionLabel}</p>}

      {error && <p className="hw-error">{error}</p>}

      {loaded && !error && rows.length === 0 && (
        <div className="card hw-empty">
          <h2>No calendar for this section.</h2>
          <p>Ask your instructor if you expected one here.</p>
        </div>
      )}

      {rows.length > 0 && (
        <table className="cal-table">
          <thead>
            <tr>
              <th scope="col" className="cal-unit-h">
                Unit
              </th>
              <th scope="col" className="cal-session-h">
                Session
              </th>
              <th scope="col" className="cal-date-h">
                Date
              </th>
              <th scope="col">Quiz &amp; What&rsquo;s Due</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const span = spans.get(i);
              const current = isCurrentWeek(row.date_text, today);
              const noClass = row.session_label === "—";
              return (
                <tr
                  key={row.sort_order}
                  className={
                    (current ? "cal-current " : "") + (noClass ? "cal-noclass" : "")
                  }
                >
                  {span !== undefined && (
                    <td className="cal-unit" rowSpan={span}>
                      <span>{row.unit}</span>
                    </td>
                  )}
                  <td className="cal-session">{row.session_label}</td>
                  <td className="cal-date">
                    {row.date_text}
                    {current && <span className="cal-now">this week</span>}
                  </td>
                  <td className="cal-note">{row.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
