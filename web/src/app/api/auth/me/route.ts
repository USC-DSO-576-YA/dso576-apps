import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { getSectionLabel } from "@/lib/core/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/auth/me — session cookie → identity (or 401). Adds the section's
// display label for the top-bar menu. NEVER includes the raw access code
// (that's /api/auth/my-code, fetched only on explicit click).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const section_label = identity.section_id
      ? await getSectionLabel(identity.section_id)
      : null;
    return json({ ok: true, identity, section_label });
  });
}
