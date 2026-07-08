"use client";

import { useState } from "react";
import SignInCard from "@/components/shared/SignInCard";
import { useApiGet } from "@/components/shared/useApiGet";
import { useStudentAuth } from "@/components/shared/useStudentAuth";
import { formatWhen } from "@/components/shared/format";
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

export default function ProfilePage() {
  const auth = useStudentAuth();
  const ready = !auth.loading && !auth.signedOut && auth.error === null;
  const profQ = useApiGet<{ ok?: boolean; profile?: Profile }>(
    ready ? "/api/me/profile" : null
  );
  const profile = profQ.data?.profile ?? null;
  const failed = auth.error !== null || profQ.error !== null;

  if (auth.loading) {
    return (
      <p className="sr-only" role="status">
        Loading…
      </p>
    );
  }

  if (auth.signedOut) {
    return (
      <>
        <h1>Your profile</h1>
        <p className="lede">Sign in to tell your instructor about yourself.</p>
        <SignInCard onSignedIn={() => void auth.retry()} />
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

      {failed && (
        <section className="card me-card">
          <p className="me-error" role="alert">
            Couldn&rsquo;t load your profile — check your connection.
          </p>
          <button
            type="button"
            onClick={() => {
              // Retry whichever half failed (re-checking auth re-arms the
              // profile fetch once it succeeds).
              void auth.retry();
              void profQ.retry();
            }}
          >
            Try again
          </button>
        </section>
      )}

      {profile && (
        <ProfileCard
          profile={profile}
          onSaved={(p) => profQ.setData((d) => ({ ...(d ?? { ok: true }), profile: p }))}
        />
      )}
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
