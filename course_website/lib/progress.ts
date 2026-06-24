// Tiny localStorage helpers for per-OS progress. No backend, no login.

import type { OS } from "@/content/site";

export const LAST_OS_KEY = "dso576:lastOS";
export const DETAIL_KEY = "dso576:detail";
export const LEVEL_KEY = "dso576:level";

/** "quick" = experienced (default, fewer clicks); "guided" = true beginner. */
export type Level = "quick" | "guided";

export function loadLevel(): Level | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(LEVEL_KEY);
  return raw === "quick" || raw === "guided" ? raw : null;
}

export function saveLevel(level: Level): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LEVEL_KEY, level);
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

export function loadDetail(): boolean {
  if (typeof window === "undefined") return true;
  const raw = window.localStorage.getItem(DETAIL_KEY);
  return raw === null ? true : raw === "1";
}

export function saveDetail(on: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(DETAIL_KEY, on ? "1" : "0");
}
