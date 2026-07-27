import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { mintAccount } from "@/lib/core/identity";
import { updateAccount } from "@/lib/core/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Admin account writes (FERPA de-identification plan §2.2.7 / §4.1). The app is
// pseudonymous: NO identity fields (name/email/github) are accepted anywhere.
//
//   POST  /api/admin/accounts/account  { section_id }
//         → EMERGENCY hand-mint (in-person add): create a pseudonymous account
//           (random handle) in a scoped section + mint its 12-char code. The
//           RAW code + handle are returned once so the instructor can hand them
//           over. (The full Accounts-tab UX — the mapping-record reminder etc.
//           — lands in a later wave; bulk creation is offline mint_accounts.py.)
//   PATCH /api/admin/accounts/account  { id, section_id }
//         → section move only (super-admin scope, lib-enforced). Identity edits
//           no longer exist.
//
// requireAdmin is the FIRST line of both verbs; per-section scope is enforced
// here (POST) / in core/accounts (PATCH).

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id.trim() : "";
    if (!sectionId) return errorJson("bad_section", 400);
    if (!(await canActOnSection(admin.scope, sectionId))) return errorJson("forbidden", 403);

    const { id, handle, code } = await mintAccount({ section_id: sectionId });
    return json({ ok: true, id, handle, code });
  });
}

export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const accountId = typeof body?.id === "string" ? body.id : "";
    if (!accountId) return errorJson("bad_request", 400);

    // Section move is the only remaining edit (scope-gated in core/accounts).
    await updateAccount(admin.scope, accountId, {
      ...(body && "section_id" in body ? { section_id: body.section_id } : {}),
    });
    return json({ ok: true });
  });
}
