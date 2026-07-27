import { NextResponse } from "next/server";

// Small JSON helpers so route handlers stay terse and always return a friendly
// shape ({ error: "code" }) rather than a raw stack trace.
//
// Ported from practice_quiz_demo/web/src/lib/http.ts, plus HttpError so
// requireAccount/requireAdmin can be a route's true first line (guard turns a
// thrown HttpError into its status instead of a blanket 500).

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function errorJson(code: string, status = 400): NextResponse {
  return NextResponse.json({ error: code }, { status });
}

/** Throwable error that guard() maps to a clean { error } response. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string
  ) {
    super(code);
    this.name = "HttpError";
  }
}

/**
 * Wrap a handler so any thrown error becomes a friendly response (never a
 * stack). Accepts any Response-returning handler (NextResponse or a raw
 * Response — e.g. the CSV download routes).
 */
export async function guard(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) return errorJson(e.code, e.status);
    console.error("[api] unhandled error:", e);
    return errorJson("server_error", 500);
  }
}
