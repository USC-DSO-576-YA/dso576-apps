"use client";

import { useCallback, useEffect, useState } from "react";
import SignInCard from "@/components/shared/SignInCard";
import { formatWhen } from "@/components/me/MePage";
import { PROFILE_FIELD_MAX, PREFERRED_NAME_MAX } from "@/lib/me/limits";

// /profile — the profile edit form, split out of /me (Peng, 2026-07-06 post-
// review restructure). Students typically fill this once (after setup, via the
// OnboardingComplete prompt or the top-bar "Edit profile" menu item); /me stays
// the routine home page. Signed out → the shared inline SignInCard (the URL
// never changes). ProfileCard moved here verbatim from MePage.tsx.

interface Profile {
  preferred_name: string;
  background: string;
  interests: string;
  goals: string;
  anything_else: string;
  updated_at: string | null;
}

type AuthState = "loading" | "signin" | "authed";

export default function ProfilePage() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const meRes = await fetch("/api/auth/me", { cache: "no-store" });
      if (meRes.status === 401) {
        setAuth("signin");
        return;
      }
      if (!meRes.ok) throw new Error(`me ${meRes.status}`);
      setAuth("authed");
      const res = await fetch("/api/me/profile", { cache: "no-store" });
      if (!res.ok) throw new Error(`profile ${res.status}`);
      const d = (await res.json()) as { profile?: Profile };
      setProfile(d.profile ?? null);
    } catch {
      setError("Couldn't load your profile — check your connection.");
      setAuth("authed");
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
        <h1>Your profile</h1>
        <p className="lede">Sign in to tell your instructor about yourself.</p>
        <SignInCard onSignedIn={() => void load()} />
      </>
    );
  }

  return (
    <>
      <h1>Your profile</h1>
      <p className="lede">
        Most students fill this in once — everything else lives on{" "}
        <a href="/me">your page</a>.
      </p>

      {error && (
        <section className="card me-card">
          <p className="me-error" role="alert">
            {error}
          </p>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </section>
      )}

      {profile && <ProfileCard profile={profile} onSaved={(p) => setProfile(p)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
function ProfileCard({
  profile,
  onSaved,
}: {
  profile: Profile;
  onSaved: (p: Profile) => void;
}) {
  const [form, setForm] = useState(profile);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferred_name: form.preferred_name,
          background: form.background,
          interests: form.interests,
          goals: form.goals,
          anything_else: form.anything_else,
        }),
      });
      const d = (await res.json().catch(() => null)) as { profile?: Profile } | null;
      if (res.ok && d?.profile) {
        onSaved(d.profile);
        setForm(d.profile);
        setNote("Saved ✓");
      } else {
        setNote("Couldn't save — try again.");
      }
    } catch {
      setNote("Couldn't save — try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card me-card" aria-label="Profile">
      <h2>About you</h2>
      <p className="me-sub">
        Your instructor reads this before office hours — a minute here goes a long way.
      </p>
      <form onSubmit={save} className="me-profile-form">
        <label>
          What should we call you?
          <input
            type="text"
            value={form.preferred_name}
            maxLength={PREFERRED_NAME_MAX}
            onChange={set("preferred_name")}
            placeholder="Preferred name"
          />
        </label>
        <label>
          Your background
          <textarea
            value={form.background}
            maxLength={PROFILE_FIELD_MAX}
            onChange={set("background")}
            placeholder="Major, work experience, how much you've coded before…"
          />
        </label>
        <label>
          Interests
          <textarea
            value={form.interests}
            maxLength={PROFILE_FIELD_MAX}
            onChange={set("interests")}
            placeholder="Inside or outside class — what are you into?"
          />
        </label>
        <label>
          Goals
          <textarea
            value={form.goals}
            maxLength={PROFILE_FIELD_MAX}
            onChange={set("goals")}
            placeholder="What do you want out of this course / your career?"
          />
        </label>
        <label>
          Anything else you&rsquo;d like your instructor to know?
          <textarea
            value={form.anything_else}
            maxLength={PROFILE_FIELD_MAX}
            onChange={set("anything_else")}
          />
        </label>
        <div className="me-form-foot">
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save profile"}
          </button>
          {note && <span className="me-note" role="status">{note}</span>}
          {!note && profile.updated_at && (
            <span className="me-note muted">Last saved {formatWhen(profile.updated_at)}</span>
          )}
        </div>
      </form>
    </section>
  );
}
