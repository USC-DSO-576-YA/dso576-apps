// Client-side store for the student's linked profile. The account widget writes
// it; the top-bar "GitHub linked" status reads it. Kept in localStorage so it
// survives reloads (the server is the source of truth, keyed by USC email).

import type { SectionId } from "@/content/site";

export const PROFILE_KEY = "dso576:profile";
const EVT = "dso576:profile";

export interface RepoState {
  status: string; // pending | invited | error
  repo_url: string | null;
  repo_full_name: string | null;
}

export interface Profile {
  name: string;
  email: string;
  section: SectionId | null;
  github_username: string | null;
  repo?: RepoState | null;
}

export function loadProfile(): Profile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    return raw ? (JSON.parse(raw) as Profile) : null;
  } catch {
    return null;
  }
}

export function saveProfile(p: Profile | null): void {
  if (typeof window === "undefined") return;
  try {
    if (p) window.localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    else window.localStorage.removeItem(PROFILE_KEY);
    window.dispatchEvent(new CustomEvent(EVT));
  } catch {
    /* ignore quota / private-mode errors */
  }
}

/** Subscribe to profile changes (this tab via CustomEvent, other tabs via storage). */
export function subscribeProfile(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === PROFILE_KEY) cb();
  };
  window.addEventListener(EVT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener("storage", onStorage);
  };
}
