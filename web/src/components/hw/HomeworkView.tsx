"use client";

import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import SignInCard from "@/components/shared/SignInCard";
import CheckinNudge from "@/components/shared/CheckinNudge";
import { checkinStale } from "@/lib/me/nudge";

// /hw client (plan §3): this week's checklist — the repo to clone (linked on
// GitHub once provisioned, plain expected name + "not yet created" note
// before, §5d), how to push, and the week's due items. The calendar link sits
// at the top. Signed out → the shared inline SignInCard (URL never changes).

interface HomeworkWeek {
  section_id: string;
  quiz_number: number;
  repo_prefix: string;
  repo_name: string;
  repo_url: string | null;
  template_repo: string | null;
  instructions_md: string;
  due_items: string[];
}

type AuthState = "loading" | "signin" | "authed";

/**
 * Format the route-composed `hw_due_before` Pacific wall-clock string
 * ("YYYY-MM-DDTHH:MM" — when the section's NEXT quiz opens) as
 * "Wed Sep 9, 12:30 pm". String-parsed on purpose: it's already the section's
 * local (Pacific) wall clock, so no timezone math may touch it. Null on any
 * surprise — the caller falls back to static copy.
 */
export function formatDueBefore(wallClock: string | null): string | null {
  if (!wallClock) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(wallClock);
  if (!m) return null;
  const [, y, mo, d, h, min] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  if (Number.isNaN(date.getTime())) return null;
  const dayText = date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const hour24 = Number(h);
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const ampm = hour24 < 12 ? "am" : "pm";
  return `${dayText}, ${hour12}:${min} ${ampm}`;
}

/** Plain text inside a react-markdown node's children (for the empty-code check). */
function textOf(children: React.ReactNode): string {
  if (children == null) return "";
  if (Array.isArray(children)) return children.map(textOf).join("");
  return typeof children === "string" || typeof children === "number"
    ? String(children)
    : "";
}

export default function HomeworkView() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [hw, setHw] = useState<HomeworkWeek | null>(null);
  // Live-class banner flag (route-composed into /api/hw): true means a live
  // question is open in the student's section RIGHT NOW — nothing more about
  // the question ever reaches this page; /class serves it.
  const [liveOpen, setLiveOpen] = useState(false);
  // When the next quiz opens (Pacific wall clock, route-composed) — the real
  // deadline for the week's work. Null → static fallback copy.
  const [dueBefore, setDueBefore] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stale-check-in nudge (plan §5b): shown when the last check-in is > 7 days
  // old (or never). Dismissal lasts this visit only — nothing is persisted.
  const [nudge, setNudge] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/hw", { cache: "no-store" });
      if (res.status === 401) {
        setAuth("signin");
        return;
      }
      if (!res.ok) throw new Error(`hw ${res.status}`);
      const d = (await res.json()) as {
        ok?: boolean;
        hw?: HomeworkWeek | null;
        hw_due_before?: string | null;
        live_class?: { open?: boolean };
      };
      setAuth("authed");
      setHw(d.hw ?? null);
      setDueBefore(d.hw_due_before ?? null);
      setLiveOpen(d.live_class?.open === true);
      setLoaded(true);
      // Lightweight follow-up read for the nudge condition (best-effort —
      // a failure just means no nudge).
      try {
        const prof = await fetch("/api/me/profile", { cache: "no-store" });
        if (prof.ok) {
          const p = (await prof.json()) as { last_checkin_at?: string | null };
          if (checkinStale(p.last_checkin_at ?? null)) setNudge(true);
        }
      } catch {
        /* no nudge */
      }
    } catch {
      setError("Couldn't load your homework — check your connection and reload.");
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

  const dueText = formatDueBefore(dueBefore);

  if (auth === "signin") {
    return (
      <>
        <h1>Homework</h1>
        <p className="lede">Sign in to see this week&rsquo;s repo and due items.</p>
        <SignInCard onSignedIn={() => void load()} />
      </>
    );
  }

  return (
    <>
      <div className="hw-head">
        <h1>{hw ? `Homework — Week ${hw.quiz_number}` : "Homework"}</h1>
        <a className="hw-calendar-link" href="/calendar">
          View your section&rsquo;s calendar &rarr;
        </a>
      </div>

      {nudge && (
        <CheckinNudge
          message="It's been a while since your last check-in — how's the course going?"
          onDismiss={() => setNudge(false)}
        />
      )}

      {error && <p className="hw-error">{error}</p>}

      {liveOpen && (
        <a className="hw-live-banner" href="/class">
          <span className="hw-live-dot" aria-hidden="true" />
          A live question is open in class — <strong>Go to Class &rarr;</strong>
        </a>
      )}

      {loaded && !error && !hw && (
        <div className="card hw-empty">
          <h2>No homework posted yet</h2>
          <p>
            Your section doesn&rsquo;t have an active homework week right now. The{" "}
            <a href="/calendar">calendar</a> shows what&rsquo;s coming up.
          </p>
        </div>
      )}

      {hw && (
        <ol className="hw-checklist">
          <li className="card hw-step">
            <h2>1 · Your repo for this week</h2>
            {hw.repo_url ? (
              <>
                <p>
                  Clone{" "}
                  <a href={hw.repo_url} target="_blank" rel="noreferrer">
                    <code>{hw.repo_name}</code>
                  </a>{" "}
                  (opens on GitHub) if you haven&rsquo;t already:
                </p>
                <pre className="hw-cmd">
                  <code>git clone {hw.repo_url}.git</code>
                </pre>
              </>
            ) : (
              <>
                <p>
                  Your repo will be named <code>{hw.repo_name}</code>.
                </p>
                <p className="hw-note">
                  This repo hasn&rsquo;t been created yet — the link will appear here once
                  it&rsquo;s provisioned. If class has started and you still don&rsquo;t see it,
                  check that your GitHub username is set (ask your instructor), then look for a
                  GitHub invitation email.
                </p>
              </>
            )}
            {hw.instructions_md && (
              /* .qcontent scopes the pre/table scroll rules (quiz.css) so
                 fenced code blocks scroll in place, not the whole page. */
              <div className="hw-instructions qcontent">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    // Live bug (Peng, 2026-07-06): the week-1 "…it creates
                    // your `…` repo" instructions can carry an EMPTY code
                    // span (instructions_md is admin-edited text, not
                    // per-student) — thread THIS student's expected repo
                    // name into it, or drop the empty element entirely.
                    code: ({ node: _node, children, ...props }) => {
                      if (!textOf(children).trim()) {
                        return hw.repo_name ? <code {...props}>{hw.repo_name}</code> : null;
                      }
                      return <code {...props}>{children}</code>;
                    },
                  }}
                >
                  {hw.instructions_md}
                </ReactMarkdown>
              </div>
            )}
          </li>

          <li className="card hw-step">
            <h2>2 · Push your work</h2>
            <p>From inside the repo folder, after making changes:</p>
            <pre className="hw-cmd">
              <code>{"git add -A\ngit commit -m \"week " + hw.quiz_number + " work\"\ngit push"}</code>
            </pre>
            <p className="hw-note">
              Pushed work is what counts — check the repo on GitHub to confirm your latest
              commit is there.
            </p>
          </li>

          <li className="card hw-step">
            <h2>3 · Due this week</h2>
            <p className="hw-note">
              {dueText
                ? `Due before your quiz on ${dueText} (start of class).`
                : "Due before your next quiz (start of class)."}
            </p>
            {hw.due_items.length > 0 ? (
              <ul className="hw-due">
                {hw.due_items.map((item, i) => (
                  // Composite key: due items are free text and can repeat.
                  <li key={`${i}-${item}`}>
                    {/^practice quiz/i.test(item) ? <a href="/quiz">{item}</a> : item}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nothing else is due this week.</p>
            )}
          </li>
        </ol>
      )}
    </>
  );
}
