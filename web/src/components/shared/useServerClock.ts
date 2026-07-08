"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// THE server-authoritative clock + live countdown (extracted from the three
// hand-rolled copies in StudentLive / LiveClassTab / ProjectorView). Client
// clocks drift; every payload that carries a deadline also carries a
// `server_now`, and the countdown must run on the SERVER's clock:
//
//   offset  = server_now - client_now   (captured when a poll lands)
//   remaining = closes_at - (client_now + offset)
//
// The poll loops stay in the components (they own session-change side effects
// and keep-last-state-on-blips) — this module owns only the clock/countdown
// concern. Pure pieces (offset math, fmtRemaining) are exported for tests.

/** Clock offset in ms (server − client) from a `server_now` ISO string, or null if unparseable. */
export function clockOffsetMs(serverNowIso: string, clientNowMs: number): number | null {
  const t = Date.parse(serverNowIso);
  return Number.isNaN(t) ? null : t - clientNowMs;
}

/** ms remaining until `closesAt` given the server-adjusted epoch ms. */
export function remainingMs(closesAtIso: string, serverNowMs: number): number {
  return Date.parse(closesAtIso) - serverNowMs;
}

/** m:ss, rounding up to the next second, clamped at 0:00. The ONE fmtRemaining. */
export function fmtRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

export interface ServerClock {
  /** Server-adjusted epoch ms, fresh at call time. */
  now: () => number;
  /** Feed the newest `server_now` from a hand-rolled poll (stable identity). */
  sync: (serverNowIso: string | null | undefined) => void;
}

/**
 * The server-adjusted clock. Declarative consumers pass the latest `server_now`
 * string (useApiGet pollers: ProjectorView, LiveClassTab); imperative pollers
 * call `sync()` from inside their fetch loop (StudentLive). The returned object
 * is stable across renders.
 */
export function useServerClock(serverNow?: string | null): ServerClock {
  const offset = useRef(0); // serverNow - clientNow (ms)
  const sync = useCallback((iso: string | null | undefined) => {
    if (!iso) return;
    const o = clockOffsetMs(iso, Date.now());
    if (o !== null) offset.current = o;
  }, []);
  // Sync DURING render (memo-style ref write), not in an effect: the render
  // that first carries a payload must already count on the server clock —
  // an effect would leave the first painted second on the client clock.
  const lastSynced = useRef<string | null>(null);
  if (serverNow != null && serverNow !== lastSynced.current) {
    lastSynced.current = serverNow;
    sync(serverNow);
  }
  const now = useCallback(() => Date.now() + offset.current, []);
  return useMemo(() => ({ now, sync }), [now, sync]);
}

/**
 * 1s-tick countdown to `closesAt` on the server clock. Returns null while
 * there is no deadline (`closesAt` null/undefined — no live question); once
 * expired it keeps ticking negative (callers render "Time's up" on <= 0).
 * The value is recomputed fresh at every render, so a new/extended deadline
 * is correct immediately — the interval only forces the once-a-second render.
 */
export function useLiveCountdown(
  clock: ServerClock,
  closesAt: string | null | undefined
): number | null {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!closesAt) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [closesAt]);
  return closesAt ? remainingMs(closesAt, clock.now()) : null;
}
