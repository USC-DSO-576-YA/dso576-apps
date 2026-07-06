import { json } from "@/lib/http";
import { clearAdminCookie } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/auth/admin/logout — clear the admin cookie.
export async function POST() {
  const res = json({ ok: true });
  clearAdminCookie(res);
  return res;
}
