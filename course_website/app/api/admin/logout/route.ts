import { json, guard } from "@/lib/http";
import { clearAdminCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/logout — clear the cw_admin cookie and exit the admin view.
export async function POST() {
  return guard(async () => {
    const res = json({ ok: true });
    clearAdminCookie(res);
    return res;
  });
}
