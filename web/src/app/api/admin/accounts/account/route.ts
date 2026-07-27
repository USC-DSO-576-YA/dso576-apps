import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { addAccount, updateAccount } from "@/lib/core/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Roster student writes (plan §6 "Roster upkeep"):
//
//   POST  /api/admin/accounts/account  { name, email?, section_id, github_username? }
//         → add a student to a section (scope-enforced) + mint their code;
//           the RAW code is returned once so the admin can hand it over.
//   PATCH /api/admin/accounts/account  { id, name?, email?, github_username?, section_id? }
//         → inline edit. github_username here is THE admin-only GitHub change
//           path (plan §3 — students can never relink after signup). A section
//           move requires the 'all' scope (lib-enforced).
//
// requireAdmin is the FIRST line of both verbs; per-student scope + field
// validation (GH_RE etc.) are enforced in core/accounts (HttpError → clean code).

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return errorJson("bad_request", 400);

    const { id, code } = await addAccount(admin.scope, {
      name: body.name,
      email: body.email,
      section_id: body.section_id,
      github_username: body.github_username,
    });
    return json({ ok: true, id, code });
  });
}

export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const accountId = typeof body?.id === "string" ? body.id : "";
    if (!accountId) return errorJson("bad_request", 400);

    await updateAccount(admin.scope, accountId, {
      ...(body && "name" in body ? { name: body.name } : {}),
      ...(body && "email" in body ? { email: body.email } : {}),
      ...(body && "github_username" in body
        ? { github_username: body.github_username }
        : {}),
      ...(body && "section_id" in body ? { section_id: body.section_id } : {}),
    });
    return json({ ok: true });
  });
}
