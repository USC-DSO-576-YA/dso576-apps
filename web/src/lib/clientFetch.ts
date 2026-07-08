// Client-side fetch with retry for transient cold-start / platform blips.
// Foundation-level (root of src/lib — imports nothing), used by the quiz
// mutation paths and by the shared useApiGet hook (ALL client GET loads).
//
// On a cold serverless function, the FIRST request can occasionally fail at the
// platform layer with a plain-text "400 Bad Request" (or a 5xx) before our handler
// runs. We retry those so a student never sees a one-off error on page load or
// commit. We do NOT retry the app's OWN errors: those come back as JSON
// (`{"error":"no_answer"}` etc., content-type application/json) and must reach the
// caller unchanged. All retried routes are reads or idempotent writes (commit /
// response upsert are idempotent server-side), so replaying a transient failure
// is safe.

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function fetchRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  { retries = 3, backoffMs = 500 }: { retries?: number; backoffMs?: number } = {}
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(input, init);
      if (res.ok || attempt === retries) return res;
      const ct = res.headers.get("content-type") ?? "";
      const transient =
        res.status >= 500 ||
        res.status === 429 ||
        (res.status === 400 && !ct.includes("application/json"));
      if (!transient) return res; // a real app error — hand it back as-is
      await sleep(backoffMs * (attempt + 1));
    } catch (e) {
      // Network/transport error — retry until we run out.
      lastErr = e;
      if (attempt === retries) throw e;
      await sleep(backoffMs * (attempt + 1));
    }
  }
  throw lastErr;
}
