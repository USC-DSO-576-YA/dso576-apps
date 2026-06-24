// Copied from practice_quiz_demo/web/src/lib/supabase.ts — keep in sync.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-only Supabase client using the SERVICE ROLE key. This bypasses RLS and
// must NEVER be imported into a client component. The anon key is never used.
//
// All data access in the app flows through this single privileged client; route
// handlers are responsible for stripping instructor-only fields (see strip.ts)
// before returning anything to the browser.

let cached: SupabaseClient | null = null;

export function getServiceClient(): SupabaseClient {
  if (cached) return cached;

  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!rawUrl) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set");
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");

  // Be forgiving if the project URL was pasted as the REST endpoint
  // (https://<ref>.supabase.co/rest/v1/). supabase-js wants only the origin.
  const url = rawUrl.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");

  cached = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cached;
}
