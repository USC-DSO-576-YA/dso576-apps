import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { setEnrollmentOpen } from "@/lib/core/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/enrollment { section_id, enrollment_open } — THE enrollment
// lock toggle (plan §3 two-phase rules, §4 route list):
//
//   enrollment_open = true  (phase 1): self-signup allowed; lost code →
//     USC email + GitHub sign-in works.
//   enrollment_open = false (phase 2): roster is FINAL — no self-signup, and
//     email+GitHub sign-in answers "Rosters are final…". Access codes only.
//     Admin reveal/re-mint (this tab) is the recovery path from then on.
//
// requireAdmin FIRST; section scope enforced in core/accounts (ps/ya lock only
// their own sections → 403 otherwise).

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      enrollment_open?: unknown;
    } | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    const open = body?.enrollment_open;
    if (!sectionId || typeof open !== "boolean") return errorJson("bad_request", 400);

    await setEnrollmentOpen(admin.scope, sectionId, open);
    return json({ ok: true, section_id: sectionId, enrollment_open: open });
  });
}
