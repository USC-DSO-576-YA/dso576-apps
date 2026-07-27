import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verify } from "@/lib/auth/cookies";
import { SESSION_COOKIE, ADMIN_COOKIE } from "@/lib/auth/session";
import { getLandingMode, resolveLandingPath } from "@/lib/core/settings";

// / — smart landing (plan §4.8 as amended by Peng 2026-07-27):
//   signed-in student            → /hw     (the weekly hub)
//   signed-in instructor (only)  → /admin
//   signed out                   → the admin-set landing mode
//                                  (app_settings 'landing_mode', core/settings):
//                                    "auto"  → /setup in week 1, /hw after
//                                              (SETUP_LANDING_UNTIL_ISO window)
//                                    "setup" → forced /setup
//                                    "hw"    → forced /hw
// This recreates the OLD enrollment-phase landing ("/setup while enrolling,
// else /hw") with a date window + admin override instead of the deleted
// enrollment_open flag. Server-side so the redirect happens before any paint.

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const jar = await cookies();

  const student = verify<{ access_code_id?: unknown }>(
    jar.get(SESSION_COOKIE)?.value
  );
  if (student && typeof student.access_code_id === "string") redirect("/hw");

  const admin = verify<{ scope?: unknown }>(jar.get(ADMIN_COOKIE)?.value);
  if (admin && typeof admin.scope === "string") redirect("/admin");

  // Signed out: the admin-set landing mode resolves the path ("auto" defers to
  // the week-1 date window). A DB blip degrades to "auto" inside getLandingMode.
  redirect(resolveLandingPath(await getLandingMode()));
}
