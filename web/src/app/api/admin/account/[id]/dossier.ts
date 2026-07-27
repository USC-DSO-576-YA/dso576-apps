import type { PastAttempt } from "@/lib/quiz/attempt";

// Dossier helpers (route.ts may only export HTTP verbs, so this lives beside
// it). Part of the route-layer dossier assembly — see route.ts for why the
// composition happens here and not in lib/me.

/** Latest attempt = most recent committed work; falls back to quiz number. */
export function pickLatestAttempt(attempts: PastAttempt[]): PastAttempt | null {
  if (attempts.length === 0) return null;
  let best: PastAttempt | null = null;
  for (const a of attempts) {
    if (!best) {
      best = a;
      continue;
    }
    const aT = a.last_committed_at;
    const bT = best.last_committed_at;
    if (aT && bT ? aT > bT : aT && !bT) best = a;
    else if (!aT && !bT && a.module.quiz_number > best.module.quiz_number) best = a;
  }
  return best;
}
