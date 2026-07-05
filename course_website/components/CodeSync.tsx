"use client";

import { useEffect } from "react";
import { loadProfile, saveProfile } from "@/lib/profile";

// Invariant: a linked student (GitHub + email) always has an access code, and the
// setup site should SHOW it — top bar, completion card, account box — without them
// re-submitting the link form. But the code is the sole login credential, so it is
// never echoed on a bare page load / prefill (S1). This bridges the two: on load,
// if the saved profile is linked but has no cached code, quietly re-fetch it
// through the gated, read-only /api/my-code (which requires the stored GitHub +
// section to match) and persist it. Every code surface subscribes to the profile,
// so they all light up the moment it lands. Renders nothing.
export default function CodeSync() {
  useEffect(() => {
    const p = loadProfile();
    if (!p || p.code || !p.email || !p.github_username) return; // have it, or not linked
    let alive = true;
    fetch("/api/my-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: p.email,
        github_username: p.github_username,
        section: p.section ?? "",
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { code?: string | null } | null) => {
        if (!alive || !d?.code) return;
        const cur = loadProfile();
        if (cur && !cur.code) saveProfile({ ...cur, code: d.code });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return null;
}
