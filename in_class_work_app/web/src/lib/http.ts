// Copied from practice_quiz_demo/web/src/lib/http.ts — keep in sync.
import { NextResponse } from "next/server";

// Small JSON helpers so route handlers stay terse and always return a friendly
// shape ({ error: "code" }) rather than a raw stack trace.

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function errorJson(code: string, status = 400): NextResponse {
  return NextResponse.json({ error: code }, { status });
}

/** Wrap a handler so any thrown error becomes a friendly 500 (never a stack). */
export async function guard(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    console.error("[api] unhandled error:", e);
    return errorJson("server_error", 500);
  }
}
