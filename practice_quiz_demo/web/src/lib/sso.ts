import { COURSE_APPS, type CourseAppKey } from "./courseApps";

// Unified silent cross-app sign-in (MIGRATION_PLAN §A / §3.4). A student who signs
// in to EITHER app is silently signed into BOTH: when an app loads and finds the
// student unauthenticated, it does ONE top-level redirect to the OTHER app's
// GET /api/sso-offer, which mints a hand-off token if that app has a session (→
// /sso?sso=<token>) or bounces straight back with ?sso=none. A sessionStorage
// guard (`dso_sso_tried`) set BEFORE the redirect makes the round-trip provably
// loop-free: at most ONE bounce, then the code-entry screen.
//
// This module is copy-synced across the quiz + in-class apps (currentKey is passed
// by the caller, so the file itself is app-agnostic). It imports only the frozen
// COURSE_APPS list — no server-only deps — so it is safe in a client component AND
// in the /api/sso-offer route.

export const SSO_TRIED_KEY = "dso_sso_tried";

/** Origin (scheme+host, no path) of a course app by key, from COURSE_APPS. */
function appOrigin(key: CourseAppKey): string | null {
  const app = COURSE_APPS.find((a) => a.key === key);
  if (!app) return null;
  try {
    return new URL(app.href).origin;
  } catch {
    return null;
  }
}

/**
 * Server-side open-redirect guard for GET /api/sso-offer. Returns the validated
 * origin (scheme+host, no path) IFF `returnParam` is one of the SSO-capable
 * course-app origins (the quiz + in-class apps); otherwise null. Rejects the setup
 * site and any foreign host, so this endpoint can never be turned into an open
 * redirect via a crafted `?return=`.
 */
export function validReturnOrigin(returnParam: string | null | undefined): string | null {
  if (!returnParam) return null;
  let u: URL;
  try {
    u = new URL(returnParam);
  } catch {
    return null;
  }
  const allowed = COURSE_APPS.filter((a) => a.sso)
    .map((a) => appOrigin(a.key))
    .filter((o): o is string => !!o);
  return allowed.includes(u.origin) ? u.origin : null;
}

/**
 * Client-side one-shot silent cross-app SSO. Call this AFTER the on-mount auth
 * check has resolved to UNAUTHENTICATED.
 *
 * - If the `dso_sso_tried` guard is already set → returns false (we already
 *   bounced once this tab; show the code-entry screen — NO redirect).
 * - Otherwise it sets the guard FIRST (the loop-guard invariant: flag written
 *   BEFORE navigation, so a return trip carrying ?sso=none can never re-trigger),
 *   then redirects THIS app to the OTHER SSO-capable app's /api/sso-offer with our
 *   own origin as the return target, and returns true.
 *
 * Returns true when a redirect was initiated (the caller should keep showing a
 * loading state rather than flashing the code-entry screen).
 */
export function trySilentSSO(currentKey: CourseAppKey): boolean {
  if (typeof window === "undefined") return false;
  let tried: string | null = null;
  try {
    tried = window.sessionStorage.getItem(SSO_TRIED_KEY);
  } catch {
    return false; // no sessionStorage → cannot guard the loop → never redirect
  }
  if (tried) return false;

  const other = COURSE_APPS.find((a) => a.sso && a.key !== currentKey);
  const otherOrigin = other ? appOrigin(other.key) : null;
  const selfOrigin = appOrigin(currentKey);
  if (!otherOrigin || !selfOrigin) return false;

  try {
    window.sessionStorage.setItem(SSO_TRIED_KEY, "1"); // GUARD — set BEFORE the redirect
  } catch {
    return false;
  }
  window.location.assign(`${otherOrigin}/api/sso-offer?return=${encodeURIComponent(selfOrigin)}`);
  return true;
}

/**
 * Clear the one-shot guard (e.g. after a successful MANUAL code login) so a later
 * logout + reopen re-checks the other app. Nice-to-have (§A.4).
 */
export function clearSsoTried(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SSO_TRIED_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Strip a `?sso=none` marker left on the URL after a no-session bounce, purely for
 * cleanliness. The sessionStorage guard — NOT this URL param — is what prevents a
 * re-loop, so removing it is always safe.
 */
export function stripSsoNoneParam(): void {
  if (typeof window === "undefined") return;
  try {
    const u = new URL(window.location.href);
    if (u.searchParams.get("sso") === "none") {
      u.searchParams.delete("sso");
      window.history.replaceState({}, "", u.pathname + u.search + u.hash);
    }
  } catch {
    /* ignore */
  }
}
