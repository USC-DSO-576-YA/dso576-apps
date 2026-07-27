import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import {
  getLandingMode,
  setLandingMode,
  resolveLandingPath,
  isLandingMode,
} from "@/lib/core/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET/POST /api/admin/settings/landing — the GLOBAL signed-out landing toggle
// (app_settings key 'landing_mode'; core/settings). requireAdmin FIRST. Any
// admin scope may toggle: it's a benign, identity-free global knob (no section
// keying, so no canActOnSection). The response also reports what "auto"
// resolves to TODAY so the Overview control can show it.

export async function GET(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    const mode = await getLandingMode();
    return json({ ok: true, mode, auto_resolves_to: resolveLandingPath("auto") });
  });
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    const body = (await req.json().catch(() => null)) as { mode?: unknown } | null;
    if (!body || !isLandingMode(body.mode)) return errorJson("bad_mode", 400);
    await setLandingMode(body.mode);
    return json({ ok: true, mode: body.mode, auto_resolves_to: resolveLandingPath("auto") });
  });
}
