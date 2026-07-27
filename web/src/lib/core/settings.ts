// Global runtime settings (FERPA plan §4.8 as amended by Peng 2026-07-27). The
// identity-free successor to the deleted per-section `enrollment_open` flag: a
// tiny name-keyed jsonb store (`app_settings`) for GLOBAL knobs toggled from
// the admin console without a deploy.
//
// First (only) key: 'landing_mode' — the signed-out landing at `/`:
//   "auto"  → the week-1 date window in core/term.ts (/setup wk 1, /hw after)
//   "setup" → force /setup
//   "hw"    → force /hw
// Missing row / bad value / any DB error → "auto" (the safe default).
//
// The enum, guard, and the pure resolver are client-safe (they import only the
// pure core/term constants); the two DB accessors use the server-only service
// client, so this module must not be imported into a client component for its
// getLandingMode/setLandingMode — the OverviewTab control talks to the route.

import { getServiceClient } from "@/lib/db";
import { isSetupLandingWindow } from "./term";

export const LANDING_MODES = ["auto", "setup", "hw"] as const;
export type LandingMode = (typeof LANDING_MODES)[number];

/** The app_settings key backing getLandingMode/setLandingMode. */
export const LANDING_MODE_KEY = "landing_mode";

/** Type guard: is `v` one of the three landing modes? (Route input validation.) */
export function isLandingMode(v: unknown): v is LandingMode {
  return typeof v === "string" && (LANDING_MODES as readonly string[]).includes(v);
}

/**
 * The signed-out landing path for a mode. PURE — the caller passes `now` for
 * testability. "auto" defers to the date window (isSetupLandingWindow); the two
 * forced modes ignore it. Extracted so page.tsx stays a thin redirect and the
 * resolution is unit-testable without next/headers.
 */
export function resolveLandingPath(
  mode: LandingMode,
  now: Date = new Date()
): "/setup" | "/hw" {
  if (mode === "setup") return "/setup";
  if (mode === "hw") return "/hw";
  return isSetupLandingWindow(now) ? "/setup" : "/hw";
}

/**
 * Read the admin-set landing mode from app_settings. Missing row, an
 * unrecognized value, or ANY error (a DB blip must never brick the landing)
 * all resolve to "auto".
 */
export async function getLandingMode(): Promise<LandingMode> {
  try {
    const { data, error } = await getServiceClient()
      .from("app_settings")
      .select("value")
      .eq("key", LANDING_MODE_KEY)
      .maybeSingle();
    if (error || !data) return "auto";
    // value is jsonb; supabase-js returns it already parsed (a bare string here).
    return isLandingMode(data.value) ? data.value : "auto";
  } catch {
    return "auto";
  }
}

/** Upsert the landing mode (the route validates the enum before calling). */
export async function setLandingMode(mode: LandingMode): Promise<void> {
  const { error } = await getServiceClient()
    .from("app_settings")
    .upsert(
      { key: LANDING_MODE_KEY, value: mode, updated_at: new Date().toISOString() },
      { onConflict: "key" }
    );
  if (error) throw new Error(`setLandingMode failed: ${error.message}`);
}
