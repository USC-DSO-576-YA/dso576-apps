// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { nextPollDelay, useAdaptivePoll, type AdaptivePollOptions } from "./useAdaptivePoll";

// The adaptive live-class poll cadence (2026-07 load reduction): fast only
// while live, slow discovery poll while idle, nothing while the tab is hidden.
// nextPollDelay is the pure decision; the hook tests drive the timer loop with
// fake timers and a stubbed document.visibilityState.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("nextPollDelay (the pure cadence decision)", () => {
  it("polls fast while live, slow while idle", () => {
    expect(nextPollDelay({ live: true, hidden: false, liveMs: 5000, idleMs: 25000 })).toBe(5000);
    expect(nextPollDelay({ live: false, hidden: false, liveMs: 5000, idleMs: 25000 })).toBe(25000);
  });

  it("a hidden tab never polls — live or not", () => {
    expect(nextPollDelay({ live: true, hidden: true, liveMs: 5000, idleMs: 25000 })).toBeNull();
    expect(nextPollDelay({ live: false, hidden: true, liveMs: 5000, idleMs: 25000 })).toBeNull();
  });
});

// ---- hook tests (fake timers + minimal render harness) ---------------------

const roots: Root[] = [];
let visibility: DocumentVisibilityState = "visible";

function setVisibility(v: DocumentVisibilityState) {
  visibility = v;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  vi.useRealTimers();
});

function renderPoll(initial: AdaptivePollOptions) {
  const poll = vi.fn();
  function Probe({ opts }: { opts: AdaptivePollOptions }) {
    useAdaptivePoll(poll, opts);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() => root.render(<Probe opts={initial} />));
  return { poll, rerender: (opts: AdaptivePollOptions) => act(() => root.render(<Probe opts={opts} />)) };
}

const BASE: AdaptivePollOptions = { enabled: true, live: false, liveMs: 5000, idleMs: 25000 };

function advance(ms: number) {
  act(() => vi.advanceTimersByTime(ms));
}

describe("useAdaptivePoll", () => {
  it("polls immediately on enable, then on the idle cadence while nothing is live", () => {
    const { poll } = renderPoll(BASE);
    expect(poll).toHaveBeenCalledTimes(1); // immediate first poll
    advance(24_999);
    expect(poll).toHaveBeenCalledTimes(1); // not yet — idle is 25s
    advance(1);
    expect(poll).toHaveBeenCalledTimes(2);
    advance(25_000);
    expect(poll).toHaveBeenCalledTimes(3);
  });

  it("does nothing while disabled, and re-fires the immediate poll on enable", () => {
    const { poll, rerender } = renderPoll({ ...BASE, enabled: false });
    advance(60_000);
    expect(poll).not.toHaveBeenCalled();
    rerender({ ...BASE, enabled: true });
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("the idle→live transition resumes the fast cadence at once (no 25s stall)", () => {
    const { poll, rerender } = renderPoll(BASE);
    expect(poll).toHaveBeenCalledTimes(1);
    // That poll discovered a live question → the component re-renders live:true.
    rerender({ ...BASE, live: true });
    advance(5_000);
    expect(poll).toHaveBeenCalledTimes(2); // 5s later, not 25s
    advance(5_000);
    expect(poll).toHaveBeenCalledTimes(3);
    // …and live→idle drops back to the slow cadence.
    rerender({ ...BASE, live: false });
    advance(5_000);
    expect(poll).toHaveBeenCalledTimes(3);
    advance(20_000);
    expect(poll).toHaveBeenCalledTimes(4);
  });

  it("a cadence change only reschedules — it does NOT fire an extra immediate poll", () => {
    const { poll, rerender } = renderPoll(BASE);
    expect(poll).toHaveBeenCalledTimes(1);
    rerender({ ...BASE, live: true });
    expect(poll).toHaveBeenCalledTimes(1); // the flip itself came from a poll
  });

  it("pauses entirely while the tab is hidden and catch-up-polls on visible", () => {
    const { poll } = renderPoll({ ...BASE, live: true });
    expect(poll).toHaveBeenCalledTimes(1);
    setVisibility("hidden");
    advance(60_000);
    expect(poll).toHaveBeenCalledTimes(1); // nothing while hidden
    setVisibility("visible");
    expect(poll).toHaveBeenCalledTimes(2); // immediate catch-up
    advance(5_000);
    expect(poll).toHaveBeenCalledTimes(3); // …then the normal cadence
  });

  it("a resetKey change fires an immediate poll (fresh session ⇒ full reload)", () => {
    const { poll, rerender } = renderPoll({ ...BASE, resetKey: "s1" });
    expect(poll).toHaveBeenCalledTimes(1);
    rerender({ ...BASE, resetKey: "s2" });
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it("immediate: false skips the first poll (something else owns the initial load)", () => {
    const { poll } = renderPoll({ ...BASE, live: true, immediate: false });
    expect(poll).not.toHaveBeenCalled(); // useApiGet-style callers already fetched
    advance(5_000);
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("stops polling on unmount", () => {
    const { poll } = renderPoll(BASE);
    for (const root of roots.splice(0)) act(() => root.unmount());
    advance(120_000);
    expect(poll).toHaveBeenCalledTimes(1);
  });
});
