// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { apiGet, ApiGetError, useApiGet } from "./useApiGet";
import { useAccountAuth } from "./useAccountAuth";

// The client data layer's contract: apiGet enforces the { ok: true } envelope
// (rejecting ok:false / envelope-less 2xx bodies — the drift that once broke a
// client), requests run through fetchRetry (transient 5xx / network blips are
// retried with backoff before an error surfaces), and the hooks give every
// consumer the same loading/error/retry behavior. No real network: fetch is
// stubbed per test; transient-path tests fake setTimeout to skip the backoff.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(jsonResponse(status, body));
}

/** Every call answers `status` (a fresh Response each time — bodies are one-shot). */
function respondEach(status: number, body: unknown) {
  fetchMock.mockImplementation(async () => jsonResponse(status, body));
}

/** Fake ONLY setTimeout (fetchRetry's backoff) and burn through it. */
function fakeBackoff() {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
}
const flushBackoff = () => vi.advanceTimersByTimeAsync(10_000);

beforeEach(() => {
  fetchMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

// ---- a minimal renderHook (node repo has no @testing-library) --------------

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

/** Flush pending promises + effects. */
const settle = () => act(async () => {});

/** Await a promise that MUST reject with an ApiGetError; return it. */
async function rejection(p: Promise<unknown>): Promise<ApiGetError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiGetError);
    return e as ApiGetError;
  }
  throw new Error("expected the promise to reject");
}

// ---- apiGet (the pure envelope check) ---------------------------------------

describe("apiGet", () => {
  it("returns the body of a { ok: true } response", async () => {
    respond(200, { ok: true, rows: [1, 2] });
    await expect(apiGet("/api/x")).resolves.toEqual({ ok: true, rows: [1, 2] });
    expect(fetchMock).toHaveBeenCalledWith("/api/x", { cache: "no-store" });
  });

  it("throws status + code from an { error } failure body", async () => {
    respond(401, { error: "unauthorized" });
    const err = await rejection(apiGet("/api/x"));
    expect(err.status).toBe(401);
    expect(err.code).toBe("unauthorized");
  });

  it("rejects a 2xx body without ok: true (envelope drift)", async () => {
    respond(200, { rows: [] });
    const err = await rejection(apiGet("/api/x"));
    expect(err.code).toBe("bad_envelope");
    expect(err.status).toBe(200);
  });

  it("rejects ok: false, surfacing the body's error code", async () => {
    respond(200, { ok: false, error: "nope" });
    const err = await rejection(apiGet("/api/x"));
    expect(err.code).toBe("nope");
  });

  it("maps a persistent transport failure to status 0 / network (after retries)", async () => {
    fakeBackoff();
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const p = rejection(apiGet("/api/x"));
    await flushBackoff();
    const err = await p;
    expect(err.status).toBe(0);
    expect(err.code).toBe("network");
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1); // it DID retry
  });

  it("maps a persistent non-JSON failure body to http_<status> (after retries)", async () => {
    fakeBackoff();
    fetchMock.mockImplementation(async () => new Response("Bad Gateway", { status: 502 }));
    const p = rejection(apiGet("/api/x"));
    await flushBackoff();
    expect((await p).code).toBe("http_502");
  });

  it("retries a transient cold-start 5xx and succeeds", async () => {
    fakeBackoff();
    fetchMock.mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }));
    respond(200, { ok: true, n: 42 });
    const p = apiGet("/api/x");
    await flushBackoff();
    await expect(p).resolves.toEqual({ ok: true, n: 42 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does NOT retry the app's own JSON errors (single fetch)", async () => {
    respond(401, { error: "unauthorized" });
    await rejection(apiGet("/api/x"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// ---- useApiGet ---------------------------------------------------------------

describe("useApiGet", () => {
  it("happy path: loading → data, error null", async () => {
    respond(200, { ok: true, n: 7 });
    const { result } = renderHook((url: string | null) => useApiGet(url), "/api/x");
    expect(result.current.loading).toBe(true);
    await settle();
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual({ ok: true, n: 7 });
    expect(result.current.error).toBeNull();
  });

  it("url null = idle: no request, not loading, until the url arrives", async () => {
    const { result, rerender } = renderHook((url: string | null) => useApiGet(url), null);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);

    respond(200, { ok: true, n: 1 });
    rerender("/api/x");
    await settle();
    expect(result.current.data).toEqual({ ok: true, n: 1 });
  });

  it("persistent failure sets error; retry clears it and loads", async () => {
    fakeBackoff();
    respondEach(500, { error: "server_error" });
    const { result } = renderHook((url: string | null) => useApiGet(url), "/api/x");
    await act(async () => {
      await flushBackoff();
    });
    expect(result.current.data).toBeNull();
    expect(result.current.error?.code).toBe("server_error");

    fetchMock.mockReset();
    respond(200, { ok: true, n: 2 });
    await act(async () => {
      await result.current.retry();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.data).toEqual({ ok: true, n: 2 });
  });

  it("a transient cold-start 5xx is retried away — the consumer never sees it", async () => {
    fakeBackoff();
    fetchMock.mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }));
    respond(200, { ok: true, n: 42 });
    const { result } = renderHook((url: string | null) => useApiGet(url), "/api/x");
    await act(async () => {
      await flushBackoff();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.data).toEqual({ ok: true, n: 42 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a dead-network refetch keeps the last good data and reports the error", async () => {
    respond(200, { ok: true, n: 3 });
    const { result } = renderHook((url: string | null) => useApiGet(url), "/api/x");
    await settle();

    fakeBackoff();
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await act(async () => {
      const p = result.current.retry();
      await flushBackoff();
      await p;
    });
    expect(result.current.data).toEqual({ ok: true, n: 3 }); // stale kept
    expect(result.current.error?.code).toBe("network");
  });

  it("rejects an ok: false body as an error, never as data", async () => {
    respond(200, { ok: false, error: "denied" });
    const { result } = renderHook((url: string | null) => useApiGet(url), "/api/x");
    await settle();
    expect(result.current.data).toBeNull();
    expect(result.current.error?.code).toBe("denied");
  });

  it("changing the url refetches", async () => {
    respond(200, { ok: true, n: 1 });
    const { result, rerender } = renderHook((url: string | null) => useApiGet(url), "/api/a");
    await settle();
    respond(200, { ok: true, n: 2 });
    rerender("/api/b");
    await settle();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/b", { cache: "no-store" });
    expect(result.current.data).toEqual({ ok: true, n: 2 });
  });

  it("setData patches held data locally (post-mutation refresh)", async () => {
    respond(200, { ok: true, n: 1 });
    const { result } = renderHook((url: string | null) => useApiGet<{ ok?: boolean; n: number }>(url), "/api/x");
    await settle();
    act(() => result.current.setData((d) => (d ? { ...d, n: 9 } : d)));
    expect(result.current.data).toEqual({ ok: true, n: 9 });
  });
});

// ---- useAccountAuth -----------------------------------------------------------

const ME = {
  ok: true,
  identity: { name: "Jane Trojan", email: "jt@usc.edu", section_id: "mon_wed" },
  section_label: "Mon/Wed 2pm",
  active_quiz: { quiz_number: 3, heading: "Quiz 3 — Loops" },
};

describe("useAccountAuth", () => {
  it("signed in: exposes identity / sectionLabel / activeQuiz", async () => {
    respond(200, ME);
    const { result } = renderHook(() => useAccountAuth(), undefined);
    expect(result.current.loading).toBe(true);
    await settle();
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/me", { cache: "no-store" });
    expect(result.current.identity?.name).toBe("Jane Trojan");
    expect(result.current.sectionLabel).toBe("Mon/Wed 2pm");
    expect(result.current.activeQuiz?.quiz_number).toBe(3);
    expect(result.current.signedOut).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("401 is signedOut — a state, not an error", async () => {
    respond(401, { error: "unauthorized" });
    const { result } = renderHook(() => useAccountAuth(), undefined);
    await settle();
    expect(result.current.signedOut).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.identity).toBeNull();
  });

  it("a non-401 failure is an error and clears the identity", async () => {
    respond(200, ME);
    const { result } = renderHook(() => useAccountAuth(), undefined);
    await settle();
    expect(result.current.identity).not.toBeNull();

    fakeBackoff();
    fetchMock.mockReset();
    respondEach(500, { error: "server_error" });
    await act(async () => {
      const p = result.current.retry();
      await flushBackoff();
      await p;
    });
    expect(result.current.error?.code).toBe("server_error");
    expect(result.current.signedOut).toBe(false);
    expect(result.current.identity).toBeNull(); // never trust a stale sign-in
  });

  it("retry after SignInCard success flips signedOut → identity", async () => {
    respond(401, { error: "unauthorized" });
    const { result } = renderHook(() => useAccountAuth(), undefined);
    await settle();
    expect(result.current.signedOut).toBe(true);

    respond(200, ME);
    await act(async () => {
      await result.current.retry();
    });
    expect(result.current.signedOut).toBe(false);
    expect(result.current.identity?.name).toBe("Jane Trojan");
  });
});
