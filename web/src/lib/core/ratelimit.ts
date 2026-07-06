// Best-effort in-memory rate limiter, applied to the public auth endpoints
// (login/signup) so 8-char codes are not brute-forceable in bursts and email
// existence is not cheaply probeable. Ported from in_class_work_app ratelimit.ts.
//
// IMPORTANT: on serverless (Vercel) each invocation may be a fresh isolate, so
// this only throttles bursts within a single warm instance. It is a cheap
// add-on, NOT the primary defense — codes are 30^8 and error responses are
// uniform. Good enough to blunt a naive flood.

const WINDOW_MS = 10_000;
const MAX_HITS = 20; // per IP per window

const hits = new Map<string, number[]>();

export function allow(ip: string, now: number = Date.now()): boolean {
  const key = ip || "unknown";
  const arr = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (arr.length >= MAX_HITS) {
    hits.set(key, arr);
    return false;
  }
  arr.push(now);
  hits.set(key, arr);
  // Opportunistic cleanup so the map doesn't grow unbounded.
  if (hits.size > 5000) {
    for (const [k, v] of hits) {
      if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
    }
  }
  return true;
}

/** Extract a client IP from forwarded headers (best-effort). */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return headers.get("x-real-ip") ?? "unknown";
}
