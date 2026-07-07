import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verify } from "@/lib/auth/cookies";
import { SESSION_COOKIE, ADMIN_COOKIE } from "@/lib/auth/session";
import { getServiceClient } from "@/lib/db";

// / — smart landing (Peng, 2026-07-06, supersedes the §3 hero+cards landing):
//   signed-in student            → /hw   (the weekly hub)
//   signed-in instructor (only)  → /admin
//   signed out, enrollment open  → /setup (pre-term onboarding funnel)
//   signed out, rosters locked   → /hw   (its inline sign-in card gates it)
// Server-side so the redirect happens before any paint.

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const jar = await cookies();

  const student = verify<{ access_code_id?: unknown }>(
    jar.get(SESSION_COOKIE)?.value
  );
  if (student && typeof student.access_code_id === "string") redirect("/hw");

  const admin = verify<{ scope?: unknown }>(jar.get(ADMIN_COOKIE)?.value);
  if (admin && typeof admin.scope === "string") redirect("/admin");

  // Signed out: any real section still enrolling → the setup funnel.
  let anyOpen = true; // fail-open to /setup (public page; safe default pre-term)
  try {
    const db = getServiceClient();
    const { data, error } = await db
      .from("sections")
      .select("id")
      .eq("is_real", true)
      .eq("enrollment_open", true)
      .limit(1);
    if (!error) anyOpen = (data ?? []).length > 0;
  } catch {
    // keep fail-open default
  }
  redirect(anyOpen ? "/setup" : "/hw");
}
