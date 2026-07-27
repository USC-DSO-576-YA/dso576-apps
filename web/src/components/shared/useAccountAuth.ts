"use client";

import { useApiGet, type ApiGetError } from "./useApiGet";

// The ONE client-side reading of GET /api/auth/me (it used to be hand-rolled
// six ways). The hook only owns the data fetching — each page still renders
// its own gate/spinner/error. A 401 is a STATE (signed out → render the
// SignInCard), never an error; any other failure clears the identity too, so
// no page ever trusts a stale "signed in" after a failed re-check.

export interface AccountMeIdentity {
  handle: string;
  section_id: string | null;
  instructor_note?: string | null;
  is_preview?: boolean;
}

export interface AccountMeResponse {
  ok?: boolean;
  identity?: AccountMeIdentity;
  section_label?: string | null;
  active_quiz?: { quiz_number: number; heading: string } | null;
}

export interface UseAccountAuthResult {
  identity: AccountMeIdentity | null;
  sectionLabel: string | null;
  activeQuiz: { quiz_number: number; heading: string } | null;
  /** True while the /api/auth/me check is in flight. */
  loading: boolean;
  /** True when the server answered 401 — render the sign-in gate. */
  signedOut: boolean;
  /** A non-401 failure (network, 5xx). 401 is signedOut, not an error. */
  error: ApiGetError | null;
  /** Re-check the session (e.g. after SignInCard succeeds, or on navigation). */
  retry: () => Promise<void>;
}

export function useAccountAuth(): UseAccountAuthResult {
  const q = useApiGet<AccountMeResponse>("/api/auth/me");
  const signedOut = q.error?.status === 401;
  const me = q.error === null ? q.data : null;
  return {
    identity: me?.identity ?? null,
    sectionLabel: me?.section_label ?? null,
    activeQuiz: me?.active_quiz ?? null,
    loading: q.loading,
    signedOut,
    error: signedOut ? null : q.error,
    retry: q.retry,
  };
}
