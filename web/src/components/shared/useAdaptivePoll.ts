"use client";

import { useEffect, useRef } from "react";

// THE adaptive poll loop for the live-class surfaces (2026-07 load reduction:
// at 350 students the flat 4s /class poll alone was ~88% of all function
// invocations — ~3.6M/mo against Vercel Hobby's 1M cap). The contract
// (docs/ARCHITECTURE.md §3 "Live-class polling"):
//
//   * poll FAST (liveMs) only while a live question/session is open;
//   * poll SLOW (idleMs) otherwise — the idle poll is how a client discovers
//     that a question opened, so it keeps running, just lazily;
//   * the poll that flips idle→live reschedules on the fast cadence at once
//     (the `live` prop change restarts the timer at liveMs);
//   * a hidden tab polls NOT AT ALL (visibilitychange pause) and fires an
//     immediate catch-up poll the moment it becomes visible again.
//
// The poll callbacks themselves stay in the components (session-change side
// effects, clock sync, keep-last-state-on-blips) — this hook owns only the
// cadence. The decision is the pure `nextPollDelay` below, so it unit-tests
// without timers.

export interface PollCadence {
  /** True while a live question/session is open (fast cadence). */
  live: boolean;
  /** True while the tab is hidden (no polling at all). */
  hidden: boolean;
  /** Fast interval, ms (while live). */
  liveMs: number;
  /** Slow interval, ms (idle — the discovery poll). */
  idleMs: number;
}

/** The next delay before polling again, or null for "don't schedule" (hidden tab). */
export function nextPollDelay(state: PollCadence): number | null {
  if (state.hidden) return null;
  return state.live ? state.liveMs : state.idleMs;
}

export interface AdaptivePollOptions {
  /** Master switch (e.g. authed). false stops polling and re-arms the immediate first poll. */
  enabled: boolean;
  live: boolean;
  liveMs: number;
  idleMs: number;
  /**
   * Restart key: when it changes (e.g. a new session id), the next effect run
   * fires an immediate poll instead of waiting a full interval.
   */
  resetKey?: string | null;
  /**
   * Fire a poll the moment polling (re)starts (default true). Pass false when
   * something else already does the initial load (e.g. useApiGet on mount) so
   * the loop only handles the repeats.
   */
  immediate?: boolean;
}

/**
 * Run `poll` on the adaptive cadence above. Fires immediately when polling
 * (re)starts — on enable and on a `resetKey` change — and merely reschedules
 * (fresh full delay) when only the cadence inputs (`live`, intervals) change,
 * since that change was itself produced by a poll that just ran.
 */
export function useAdaptivePoll(poll: () => void | Promise<void>, opts: AdaptivePollOptions): void {
  const pollRef = useRef(poll);
  pollRef.current = poll;
  // The resetKey whose immediate first poll already ran; null = not started.
  const startedFor = useRef<string | null>(null);
  const { enabled, live, liveMs, idleMs } = opts;
  const resetKey = opts.resetKey ?? "";
  const immediate = opts.immediate !== false;

  useEffect(() => {
    if (!enabled) {
      startedFor.current = null; // re-arm the immediate poll for the next enable
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      const delay = nextPollDelay({
        live,
        hidden: document.visibilityState === "hidden",
        liveMs,
        idleMs,
      });
      if (delay === null) return; // hidden: visibilitychange resumes below
      timer = setTimeout(tick, delay);
    };
    const tick = () => {
      timer = null;
      void pollRef.current();
      schedule();
    };
    if (immediate && startedFor.current !== resetKey) {
      startedFor.current = resetKey;
      // A tab that mounts hidden waits for visibility (the visible handler
      // fires the catch-up poll).
      if (document.visibilityState !== "hidden") tick();
    } else {
      startedFor.current = resetKey;
      schedule();
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      } else {
        // Visible again: immediate catch-up poll, then the normal cadence.
        if (timer) clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, live, liveMs, idleMs, resetKey, immediate]);
}
