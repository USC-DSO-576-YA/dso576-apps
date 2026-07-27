import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verify } from "@/lib/auth/cookies";
import { SESSION_COOKIE, ADMIN_COOKIE } from "@/lib/auth/session";

// / — smart landing (plan §4.8, supersedes the enrollment-gated funnel):
//   signed-in student            → /hw   (the weekly hub)
//   signed-in instructor (only)  → /admin
//   signed out                   → /hw   (its inline sign-in card gates it)
// There is no signup/enrollment concept anymore — everyone lands on /hw.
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

  // Signed out: the weekly hub gates itself with an inline sign-in card.
  redirect("/hw");
}
