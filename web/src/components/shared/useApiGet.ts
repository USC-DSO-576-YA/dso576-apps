"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchRetry } from "@/lib/clientFetch";

// The ONE way client components load a JSON GET endpoint. Every JSON API in
// this app answers with the standard envelope — success bodies are
// `{ ok: true, … }`, failures are `{ error: "code" }` with a non-2xx status
// (docs/ARCHITECTURE.md §3) — so the ok-check lives HERE and nowhere else.
// Requests go through fetchRetry, so cold-start/platform transients (5xx, 429,
// non-JSON 400) are retried before an error ever surfaces; the app's own JSON
// errors come back on the first try, unchanged. Mutations (POST/PATCH/DELETE)
// stay hand-written in their components; this hook only owns the load path:
// data / loading / error / retry.

export class ApiGetError extends Error {
  constructor(
    /** HTTP status; 0 = the request never got a response (network). */
    public status: number,
    /** Machine code: the body's `error` field, "network", or "bad_envelope". */
    public code: string
  ) {
    super(code);
    this.name = "ApiGetError";
  }
}

/** GET `url`, parse JSON, enforce the { ok: true } envelope. Throws ApiGetError. */
export async function apiGet<T extends { ok?: boolean }>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetchRetry(url, { cache: "no-store" });
  } catch {
    throw new ApiGetError(0, "network");
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new ApiGetError(res.status, body?.error ?? `http_${res.status}`);
  if (!body || body.ok !== true) {
    // A 2xx without ok:true is a contract violation (the drift this hook exists
    // to catch) — surface it as an error, never as data.
    throw new ApiGetError(res.status, body?.error ?? "bad_envelope");
  }
  return body;
}

export interface UseApiGetResult<T> {
  /** The last successful payload (kept through refetch failures), or null. */
  data: T | null;
  /** True while a request is in flight. */
  loading: boolean;
  /** The last attempt's failure (cleared when a fetch starts), or null. */
  error: ApiGetError | null;
  /** Re-run the fetch (awaitable — resolves when the attempt settles). */
  retry: () => Promise<void>;
  /** Patch the held data locally (e.g. after a mutation returned fresh rows). */
  setData: React.Dispatch<React.SetStateAction<T | null>>;
}

/**
 * Load a GET endpoint with uniform loading/error/retry state.
 * `url === null` means "not yet" (e.g. wait for auth) — no request is made
 * until it becomes a string; changing the string refetches.
 */
export function useApiGet<T extends { ok?: boolean }>(url: string | null): UseApiGetResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiGetError | null>(null);
  const [loading, setLoading] = useState(url !== null);
  const seq = useRef(0); // stale responses (superseded or unmounted) are dropped
  const urlRef = useRef(url);
  urlRef.current = url;

  const retry = useCallback(async () => {
    const u = urlRef.current;
    if (u === null) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const body = await apiGet<T>(u);
      if (seq.current !== id) return;
      setData(body);
    } catch (e) {
      if (seq.current !== id) return;
      setError(e instanceof ApiGetError ? e : new ApiGetError(0, "network"));
    } finally {
      if (seq.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (url === null) return;
    void retry();
  }, [url, retry]);

  useEffect(() => {
    return () => {
      seq.current++; // unmount: orphan any in-flight response
    };
  }, []);

  return { data, loading, error, retry, setData };
}
