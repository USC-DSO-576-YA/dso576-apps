import { json, guard } from "@/lib/http";
import { clearAdminCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/logout — clears the icw_admin cookie.
export async function POST() {
  return guard(async () => {
    const res = json({ ok: true });
    clearAdminCookie(res);
    return res;
  });
}
