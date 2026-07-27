// Best-effort in-memory rate limiter, applied to the public login endpoint (the
// ONLY unauthenticated write surface after FERPA de-identification — there is no
// signup) so 12-char codes are not brute-forceable in bursts. Ported from
// in_class_work_app ratelimit.ts.
//
// IMPORTANT: on serverless (Vercel) each invocation may be a fresh isolate, so
// this only throttles bursts within a single warm instance. It is a cheap
// add-on, NOT the primary defense — codes are 30^12 and error responses are
// uniform (ok / bad_code / rate_limited). Good enough to blunt a naive flood.

const WINDOW_MS = 10_000;
const MAX_HITS = 20; // per key per window (default bucket)

// Student login gets a much looser per-IP budget: a whole classroom can sit
// behind ONE campus NAT IP, and the first-class sign-in rush would 429
// legitimate students at 20/10s. The 30^12 code space + uniform error responses
// remain the primary defense (see header comment); this still blunts a flood.
const AUTH_MAX_HITS = 120;

const hits = new Map<string, number[]>();

export function allow(ip: string, now: number = Date.now(), maxHits: number = MAX_HITS): boolean {
  const key = ip || "unknown";
  const arr = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (arr.length >= maxHits) {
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

/** The student login limiter: 120 hits/10s/IP in its own "auth:" bucket
 *  (classroom-NAT-friendly — see AUTH_MAX_HITS). Everything else keeps the
 *  default 20 via allow(). */
export function allowAuth(ip: string, now: number = Date.now()): boolean {
  return allow(`auth:${ip || "unknown"}`, now, AUTH_MAX_HITS);
}

/** Extract a client IP from forwarded headers (best-effort). */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return headers.get("x-real-ip") ?? "unknown";
}
