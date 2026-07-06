import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/auth/admin/me — is a dso_admin cookie present + valid? Used by the
// landing page to show the "Admin console" card only to instructors. Returns
// the scope; 401 otherwise (the shared guard shape).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const session = requireAdmin(req);
    return json({ ok: true, scope: session.scope });
  });
}
