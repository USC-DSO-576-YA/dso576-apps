// Server-only Supabase client using the SERVICE ROLE key. Copied from the other
// two course apps (in_class_work_app / practice_quiz_demo) — keep in sync.
//
// This bypasses RLS and must NEVER be imported into a client component. All
// course apps share ONE Supabase project; this site reads/writes the `students`
// table (adding github_username) plus its own `cw_repos` table.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cached: SupabaseClient | null = null;

/** True when the Supabase env vars are present (profile saving is possible). */
export function supabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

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
