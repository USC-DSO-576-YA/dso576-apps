// Setup-pathway progression state (feature area: setup). Ported from
// course_website lib/progress.ts. This is CLIENT-side, per-device localStorage:
// which walk-through steps are checked off, per OS, plus the walk/expert mode.
// It is deliberately NOT account state — a student can work through the guide
// before creating an account, and progress is device-local by design.
//
// (The old lib/profile.ts localStorage profile/code cache DIED — the session
// cookie + /api/auth/me replace it, plan §3.)

import type { OS } from "@/content/site";

export const LAST_OS_KEY = "dso576:lastOS";
export const MODE_KEY = "dso576:mode";

/** "walk" = step-by-step walk-through (default); "expert" = all commands at once. */
export type Mode = "walk" | "expert";

export function loadMode(): Mode | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(MODE_KEY);
  return raw === "walk" || raw === "expert" ? raw : null;
}

export function saveMode(mode: Mode): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(MODE_KEY, mode);
}

export function progKey(os: OS): string {
  return `dso576:progress:${os}`;
}

export function loadDone(os: OS): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(progKey(os));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function saveDone(os: OS, done: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(progKey(os), JSON.stringify([...done]));
    window.localStorage.setItem(LAST_OS_KEY, os);
  } catch {
    /* ignore quota / private-mode errors */
  }
}
