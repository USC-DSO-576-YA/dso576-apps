// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  clockOffsetMs,
  fmtRemaining,
  remainingMs,
  useLiveCountdown,
  useServerClock,
} from "./useServerClock";

// The server-authoritative clock: pure offset/remaining math + fmtRemaining
// (the ONE copy — StudentLive, LiveClassTab, ProjectorView all render it), and
// a smoke test that the hooks compute a countdown off the server offset.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("clockOffsetMs", () => {
  it("is server_now minus the client clock (client behind ⇒ positive)", () => {
    const client = Date.parse("2026-07-07T10:00:00.000Z");
    expect(clockOffsetMs("2026-07-07T10:00:05.000Z", client)).toBe(5_000);
    expect(clockOffsetMs("2026-07-07T09:59:30.000Z", client)).toBe(-30_000);
    expect(clockOffsetMs("2026-07-07T10:00:00.000Z", client)).toBe(0);
  });

  it("returns null for an unparseable server_now (offset keeps its last value)", () => {
    expect(clockOffsetMs("not-a-date", Date.now())).toBeNull();
  });
});

describe("remainingMs", () => {
  it("is closes_at minus the server-adjusted now (negative once expired)", () => {
    const serverNow = Date.parse("2026-07-07T10:00:00.000Z");
    expect(remainingMs("2026-07-07T10:01:30.000Z", serverNow)).toBe(90_000);
    expect(remainingMs("2026-07-07T09:59:59.000Z", serverNow)).toBe(-1_000);
  });
});

describe("fmtRemaining", () => {
  it("formats m:ss, rounding up to the next second", () => {
    expect(fmtRemaining(61_000)).toBe("1:01");
    expect(fmtRemaining(60_500)).toBe("1:01");
    expect(fmtRemaining(5_000)).toBe("0:05");
    expect(fmtRemaining(1)).toBe("0:01");
  });

  it("clamps at 0:00 once expired", () => {
    expect(fmtRemaining(0)).toBe("0:00");
    expect(fmtRemaining(-3_000)).toBe("0:00");
  });

  it("pads seconds and carries whole minutes", () => {
    expect(fmtRemaining(600_000)).toBe("10:00");
    expect(fmtRemaining(59_000)).toBe("0:59");
  });
});

// ---- hook smoke tests (same minimal harness as useApiGet.test.tsx) ---------

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

function renderHook<P, T>(use: (props: P) => T, initialProps: NoInfer<P>) {
  const result = { current: undefined as unknown as T };
  function Probe({ hookProps }: { hookProps: P }) {
    result.current = use(hookProps);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() => root.render(<Probe hookProps={initialProps} />));
  return {
    result,
    rerender: (props: P) => act(() => root.render(<Probe hookProps={props} />)),
  };
}

describe("useServerClock + useLiveCountdown", () => {
  it("counts down against the server clock, not the client clock", () => {
    // Server 60s ahead of the client; question closes 90 SERVER-seconds out.
    const serverNow = new Date(Date.now() + 60_000);
    const closesAt = new Date(serverNow.getTime() + 90_000).toISOString();
    const { result } = renderHook(
      (p: { serverNow: string; closesAt: string | null }) => {
        const clock = useServerClock(p.serverNow);
        return useLiveCountdown(clock, p.closesAt);
      },
      { serverNow: serverNow.toISOString(), closesAt }
    );
    // ~90s remaining (client-only math would say ~150s).
    expect(result.current).not.toBeNull();
    expect(Math.abs((result.current as number) - 90_000)).toBeLessThan(2_000);
  });

  it("is null while there is no deadline, and immediate when one appears", () => {
    const serverNow = new Date().toISOString();
    const { result, rerender } = renderHook(
      (p: { serverNow: string; closesAt: string | null }) => {
        const clock = useServerClock(p.serverNow);
        return useLiveCountdown(clock, p.closesAt);
      },
      { serverNow, closesAt: null }
    );
    expect(result.current).toBeNull();

    const closesAt = new Date(Date.now() + 30_000).toISOString();
    rerender({ serverNow, closesAt });
    expect(Math.abs((result.current as number) - 30_000)).toBeLessThan(2_000);
  });
});
