"use client";

import { useEffect, useState } from "react";
import SignInCard from "@/components/shared/SignInCard";

// / — the landing (plan §3): hero + the inline SignInCard signed out; signed
// in, status cards — the live class question promotes itself to the top, the
// quiz card shows the section's current module — and an "Admin console" card
// ONLY when a valid dso_admin cookie is present (GET /api/auth/admin/me).

interface Identity {
  name: string;
  email: string | null;
  section_id: string | null;
  active_module_id: string | null;
}

interface LiveState {
  live: boolean;
  title?: string;
  closes_at?: string;
}

/** The active quiz, humanized by /api/auth/me ("Quiz N — Title"). */
interface ActiveQuiz {
  quiz_number: number;
  heading: string;
}

export default function HomePage() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "out" }
    | { status: "in"; identity: Identity; activeQuiz: ActiveQuiz | null }
  >({ status: "loading" });
  const [live, setLive] = useState<LiveState | null>(null);
  const [adminScope, setAdminScope] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; identity?: Identity; active_quiz?: ActiveQuiz | null } | null) => {
        if (!alive) return;
        setState(
          d?.ok && d.identity
            ? { status: "in", identity: d.identity, activeQuiz: d.active_quiz ?? null }
            : { status: "out" }
        );
      })
      .catch(() => {
        if (alive) setState({ status: "out" });
      });
    // The admin card check is independent of the student session.
    fetch("/api/auth/admin/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; scope?: string } | null) => {
        if (alive && d?.ok && d.scope) setAdminScope(d.scope);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Signed in → is there a live class question to promote?
  useEffect(() => {
    if (state.status !== "in") return;
    let alive = true;
    fetch("/api/class/live", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: LiveState | null) => {
        if (alive) setLive(d);
      })
      .catch(() => {
        if (alive) setLive(null);
      });
    return () => {
      alive = false;
    };
  }, [state.status]);

  if (state.status === "loading") {
    return (
      <div className="container">
        <p className="sr-only" role="status">
          Loading…
        </p>
      </div>
    );
  }

  if (state.status === "out") {
    return (
      <div className="container">
        <div className="hero">
          <div className="kicker">USC Marshall · DSO 576</div>
          <h1>Algorithmic Thinking with Python</h1>
          <p className="lede">
            Practice quizzes, in-class work, and weekly homework — one place, one sign-in.
          </p>
        </div>
        <SignInCard onSignedIn={() => window.location.reload()} />
        <p className="landing-setup-nudge">
          Setting up a new laptop? Start with the <a href="/setup">setup guide</a> — it creates
          your account along the way. Or browse the <a href="/help">help page</a>.
        </p>
        {adminScope && (
          <div className="home-cards">
            <a className="home-card admin-card" href="/admin">
              <h3>Admin console</h3>
              <p>Live class, quizzes, roster (scope: {adminScope}).</p>
            </a>
          </div>
        )}
      </div>
    );
  }

  const identity = state.identity;
  const firstName = identity.name.split(" ")[0];
  const isLive = Boolean(live?.live);

  return (
    <div className="container">
      <h1>Welcome back, {firstName}</h1>
      <p className="lede">Pick up where you left off.</p>

      {isLive && (
        <a className="home-card live-card" href="/class">
          <span className="live-badge">● Live now</span>
          <h3>{live?.title || "In-class question"}</h3>
          <p>Your section has a question open — answer it before it closes.</p>
          <span className="live-cta">Answer now →</span>
        </a>
      )}

      <div className="home-cards">
        {!isLive && (
          <a className="home-card" href="/class">
            <h3>Class</h3>
            <p>No question is live right now — your history is here when class starts.</p>
          </a>
        )}
        <a className="home-card" href="/quiz">
          <h3>Practice quiz</h3>
          <p>
            {state.activeQuiz
              ? `This week's closed-book practice: ${state.activeQuiz.heading}.`
              : identity.active_module_id
                ? "This week's closed-book practice."
                : "No quiz assigned yet — check back after class."}
          </p>
        </a>
        <a className="home-card" href="/hw">
          <h3>Homework</h3>
          <p>This week&rsquo;s repo and due items.</p>
        </a>
        <a className="home-card" href="/calendar">
          <h3>Calendar</h3>
          <p>Your section&rsquo;s schedule and due dates.</p>
        </a>
        <a className="home-card" href="/me">
          <h3>My page</h3>
          <p>Profile, weekly check-in, quiz history, and repos.</p>
        </a>
        <a className="home-card" href="/setup">
          <h3>Setup</h3>
          <p>Laptop setup guide &amp; your repo — revisit any time.</p>
        </a>
        {adminScope && (
          <a className="home-card admin-card" href="/admin">
            <h3>Admin console</h3>
            <p>Live class, quizzes, roster (scope: {adminScope}).</p>
          </a>
        )}
      </div>
      <p className="landing-help-line">
        Something broken? The <a href="/help">help page</a> has fixes and the glossary.
      </p>
    </div>
  );
}
