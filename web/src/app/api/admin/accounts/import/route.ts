import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { importRosterCsv } from "@/lib/core/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/accounts/import { section_id, csv } — per-section RE-RUNNABLE
// roster import (plan §6), same upsert semantics as scripts/import_roster.py:
// match by normalized email; name + section set authoritatively; codes minted
// for new students; students of THIS section absent from the file flagged
// on_roster=false (never deleted; other sections untouched). Returns the
// added/updated/flagged/skipped report. requireAdmin FIRST; target-section
// scope enforced in core/accounts (→ 403).

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      csv?: unknown;
    } | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    const csv = typeof body?.csv === "string" ? body.csv : "";
    if (!sectionId || !csv.trim()) return errorJson("bad_request", 400);

    const report = await importRosterCsv(admin.scope, sectionId, csv);
    return json({ ok: true, ...report });
  });
}
