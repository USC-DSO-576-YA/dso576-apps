"use client";

import { useEffect, useState } from "react";
import SignInCard from "@/components/shared/SignInCard";

// Landing stub (phase 1): hero + the inline SignInCard when signed out;
// placeholder cards when signed in. The real status cards (live class question
// promoting itself, quiz progress, homework due) arrive with their feature
// areas in later phases.

interface Identity {
  name: string;
  email: string | null;
  section_id: string | null;
}

export default function HomePage() {
  const [state, setState] = useState<
    { status: "loading" } | { status: "out" } | { status: "in"; identity: Identity }
  >({ status: "loading" });

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; identity?: Identity } | null) => {
        if (!alive) return;
        setState(d?.ok && d.identity ? { status: "in", identity: d.identity } : { status: "out" });
      })
      .catch(() => {
        if (alive) setState({ status: "out" });
      });
    return () => {
      alive = false;
    };
  }, []);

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
            Practice quizzes, in-class work, and weekly homework — one place, one
            sign-in.
          </p>
        </div>
        <SignInCard onSignedIn={() => window.location.reload()} />
      </div>
    );
  }

  const firstName = state.identity.name.split(" ")[0];
  return (
    <div className="container">
      <h1>Welcome back, {firstName}</h1>
      <p className="lede">Pick up where you left off.</p>
      <div className="home-cards">
        <a className="home-card" href="/quiz">
          <h3>Practice quiz</h3>
          <p>This week&rsquo;s closed-book practice.</p>
          <span className="soon">Coming soon</span>
        </a>
        <a className="home-card" href="/class">
          <h3>Class</h3>
          <p>Answer the live in-class question.</p>
          <span className="soon">Coming soon</span>
        </a>
        <a className="home-card" href="/hw">
          <h3>Homework</h3>
          <p>This week&rsquo;s repo and due items.</p>
          <span className="soon">Coming soon</span>
        </a>
        <a className="home-card" href="/me">
          <h3>My page</h3>
          <p>Profile, history, and repos.</p>
          <span className="soon">Coming soon</span>
        </a>
      </div>
    </div>
  );
}
