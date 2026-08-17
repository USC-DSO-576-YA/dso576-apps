import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { mintAccount } from "@/lib/core/identity";
import { updateAccountSection, deleteAccount } from "@/lib/core/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Admin account writes (FERPA de-identification plan §2.2.7 / §4.5). The app is
// pseudonymous: NO identity fields (name/email/github) are accepted anywhere.
//
//   POST   { section_id }  → EMERGENCY hand-mint (in-person add): create a
//          pseudonymous account (random handle) in a scoped section + mint its
//          12-char code. The RAW code + handle are returned once so the
//          instructor can hand them over. Nothing records WHO got it — the
//          instructor keeps that association on USC systems, outside this repo
//          (2026-08-17: no roster, no mapping file, no identity anywhere here).
//   PATCH  { id, section_id } → section move only (super-admin scope, enforced).
//   DELETE { id }          → delete a CONFIRMED DROP (cascades). REFUSES the two
//          preview accounts (preview_owner IS NOT NULL → 400).
//
// requireAdmin is the FIRST line of every verb; per-section scope is enforced.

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
    if (!(body && "section_id" in body)) return errorJson("bad_request", 400);

    await updateAccountSection(admin.scope, accountId, body.section_id);
    return json({ ok: true });
  });
}

export async function DELETE(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const accountId = typeof body?.id === "string" ? body.id : "";
    if (!accountId) return errorJson("bad_request", 400);

    await deleteAccount(admin.scope, accountId);
    return json({ ok: true });
  });
}
