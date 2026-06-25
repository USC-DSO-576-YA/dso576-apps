// Optional class roster. If present, the student name field becomes an
// autocomplete and submissions get matched to roster id/email for clean grading.
// Source: ROSTER_JSON env var (a JSON array) if set, else the bundled
// src/data/roster.json (committed; a class name list isn't sensitive). An empty
// array means "no roster" => free-text name entry.

import rosterData from "@/data/roster.json";
import { nameKey } from "./nameKey";
import { cohortLabel } from "./cohorts";
import type { RosterEntry } from "./types";

let cached: RosterEntry[] | null = null;

function normalize(arr: unknown): RosterEntry[] {
  if (!Array.isArray(arr)) return [];
  const out: RosterEntry[] = [];
  for (const e of arr) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.trim() : "";
    if (!name) continue;
    out.push({
      name,
      id: typeof o.id === "string" || typeof o.id === "number" ? String(o.id) : undefined,
      email: typeof o.email === "string" ? o.email : undefined,
      cohort: cohortLabel(o.cohort) ?? (typeof o.cohort === "string" ? o.cohort : undefined),
    });
  }
  return out;
}

export function loadRoster(): RosterEntry[] {
  if (cached) return cached;
  const envRaw = process.env.ROSTER_JSON;
  if (envRaw) {
    try {
      cached = normalize(JSON.parse(envRaw));
      return cached;
    } catch {
      /* fall through to bundled file */
    }
  }
  cached = normalize(rosterData as unknown);
  return cached;
}

export function rosterNames(): string[] {
  return loadRoster().map((e) => e.name);
}

/** Match a typed name to a roster entry by normalized key, or null. */
export function matchRoster(name: string): RosterEntry | null {
  const key = nameKey(name);
  if (!key) return null;
  for (const e of loadRoster()) {
    if (nameKey(e.name) === key) return e;
  }
  return null;
}

export interface ResolvedIdentity {
  student_name: string;
  name_key: string;
  identity_key: string;
  student_id: string | null;
  email: string | null;
  cohort: string | null;
}

export interface SelfEntered {
  email?: string | null;
  cohort?: string | null; // canonical label (already validated)
}

/**
 * Resolve a typed name to the submission identity. When the name matches a
 * roster entry with an id, that id keys the upsert (so two real "John Smith"s
 * with distinct ids don't clobber each other); otherwise the normalized name
 * key is used. A roster match's email/cohort win; otherwise the student's
 * self-entered email/cohort (off-roster add flow) are kept.
 */
export function resolveIdentity(name: string, self: SelfEntered = {}): ResolvedIdentity {
  const nk = nameKey(name);
  const match = matchRoster(name);
  const email = match?.email ?? (self.email && self.email.trim() ? self.email.trim() : null);
  const cohort = match?.cohort ?? (self.cohort && self.cohort.trim() ? self.cohort.trim() : null);
  return {
    student_name: match?.name ?? name.trim(),
    name_key: nk,
    identity_key: match?.id ? `id:${match.id}` : nk,
    student_id: match?.id ?? null,
    email,
    cohort,
  };
}
