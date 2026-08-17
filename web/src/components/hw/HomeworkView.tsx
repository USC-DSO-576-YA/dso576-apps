"use client";

import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import SignInCard from "@/components/shared/SignInCard";
import CheckinNudge from "@/components/shared/CheckinNudge";
import { checkinStale } from "@/lib/me/nudge";

// /hw client (FERPA de-identification plan §2.3/§4.4): this week's shared COURSE
// repo — clone command + View-on-GitHub + Download-ZIP — plus the week's
// instructions and due items. The per-student GitHub provisioning subsystem is
// gone: every student in a section clones the SAME repo (hw_weeks.clone_repo).
// The calendar link sits at the top. Signed out → the shared inline SignInCard.

interface RepoLinks {
  github_url: string;
  clone_url: string;
  zip_url: string;
}

interface HomeworkWeek {
  section_id: string;
  quiz_number: number;
  clone_repo: string | null;
  links: RepoLinks | null;
  instructions_md: string;
  due_items: string[];
}

type AuthState = "loading" | "signin" | "authed";

// The subtle note shown on EVERY week (private repos are the norm after week 2).
const PRIVATE_WEEK_NOTE =
  "Repo or ZIP not loading? You must be signed in to GitHub and have accepted your org invite (github.com/notifications) — still stuck? email your instructor.";

/**
 * Format the route-composed `hw_due_before` Pacific wall-clock string
 * ("YYYY-MM-DDTHH:MM" — when THIS module's quiz starts) as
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

/** Repo folder name (the `cd` target after cloning) from an "owner/repo" or a
 *  clone URL — the last path segment, minus any trailing ".git". Null-safe. */
function repoFolderName(cloneRepo: string | null): string | null {
  if (!cloneRepo) return null;
  const cleaned = cloneRepo.trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  const seg = cleaned.split("/").pop();
  return seg || null;
}

/** One copyable command line (caption + code + copy button), styled like the
 *  setup pathway's command blocks but local to /hw (component-layer boundary
 *  keeps hw/ from importing setup/). */
function CmdLine({ caption, code }: { caption: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* the command is visible on screen anyway */
    }
  };
  return (
    <div className="hw-cmdline">
      <div className="hw-cmdline-cap">{caption}</div>
      <div className="hw-cmdline-box">
        <pre className="hw-cmd">
          <code>{code}</code>
        </pre>
        <button type="button" className="btn hw-cmdline-copy" onClick={() => void copy()}>
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
    </div>
  );
}

/**
 * The week block: the shared course repo as a stepwise copy-paste block
 * (cd into ~/dso576 → clone → cd in → open in VS Code) with View-on-GitHub +
 * Download-ZIP links, the instructions, the private-week note, and the week's
 * due items. Pure/presentational — exported for the render test.
 */
export function WeekView({ hw, dueText }: { hw: HomeworkWeek; dueText: string | null }) {
  const repoFolder = repoFolderName(hw.clone_repo);

  return (
    <ol className="hw-checklist">
      <li className="card hw-step">
        <h2>1 · This week&rsquo;s repo</h2>
        {hw.links && repoFolder ? (
          <>
            <p>
              Clone this week&rsquo;s course repo into your <code>dso576</code> folder — copy
              each block, top to bottom (already have it? just run the last block to open it):
            </p>
            <CmdLine caption="Go to your course folder:" code="cd ~/dso576" />
            <p className="hw-note">
              Check: <code>pwd</code> should print a path that ends in <code>/dso576</code>.
            </p>
            <CmdLine caption="Clone this week's repo:" code={`git clone ${hw.links.clone_url}`} />
            <CmdLine caption="Step into it and open it in VS Code:" code={`cd ${repoFolder}\ncode .`} />
            <div className="hw-repo-links">
              <a href={hw.links.github_url} target="_blank" rel="noreferrer">
                View on GitHub
              </a>
              <a href={hw.links.zip_url}>Download ZIP</a>
            </div>
          </>
        ) : (
          <p className="hw-note">
            This week&rsquo;s repo hasn&rsquo;t been posted yet — check the{" "}
            <a href="/calendar">calendar</a> or ask your instructor.
          </p>
        )}
        {hw.instructions_md && (
          /* .qcontent scopes the pre/table scroll rules (quiz.css) so fenced
             code blocks scroll in place, not the whole page. */
          <div className="hw-instructions qcontent">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{hw.instructions_md}</ReactMarkdown>
          </div>
        )}
        <p className="hw-note hw-private-note">{PRIVATE_WEEK_NOTE}</p>
      </li>

      <li className="card hw-step">
        <h2>2 · Due this week</h2>
        <p className="hw-note">
          {dueText
            ? `Due before your quiz on ${dueText} (start of class).`
            : "Due before this module's quiz (start of class)."}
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
  );
}

export default function HomeworkView() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [hw, setHw] = useState<HomeworkWeek | null>(null);
  // Live-class banner flag (route-composed into /api/hw): true means a live
  // question is open in the student's section RIGHT NOW — nothing more about
  // the question ever reaches this page; /class serves it.
  const [liveOpen, setLiveOpen] = useState(false);
  // When THIS module's quiz starts (Pacific wall clock, route-composed) — the
  // real deadline for the week's work, since quiz N closes module N.
  // Null → static fallback copy.
  const [dueBefore, setDueBefore] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stale-check-in nudge: shown when the last check-in is > 7 days old (or
  // never). Dismissal lasts this visit only — nothing is persisted.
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
      // Lightweight follow-up read for the nudge condition (best-effort — a
      // failure just means no nudge). The last check-in date drives staleness.
      try {
        const prof = await fetch("/api/me/checkin", { cache: "no-store" });
        if (prof.ok) {
          const p = (await prof.json()) as { checkins?: { created_on?: string }[] };
          if (checkinStale(p.checkins?.[0]?.created_on ?? null)) setNudge(true);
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
        {/* New students land here from `/` after week 1 — point them at the
            public, code-optional setup pathway before the sign-in card. */}
        <a className="hw-setup-pointer" href="/setup">
          <strong>New to the course? Start with Setup →</strong>
          <span>Get your laptop ready and clone this week&rsquo;s project — no code needed.</span>
        </a>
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

      {hw && <WeekView hw={hw} dueText={dueText} />}
    </>
  );
}
