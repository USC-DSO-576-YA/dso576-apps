import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { listSampleSettings, updateSampleSettings } from "@/lib/quiz/sampleSettings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET/POST /api/admin/quiz/sample-settings — per-quiz sample sizing (the
// SAMPLE_QUIZZES_PLAN "Admin control" card): each module's runtime knobs
// (sample_size_override, expected_samples) plus the computed S / supported /
// E_eff / R via lib/quiz/samples. requireAdmin FIRST. This is a GLOBAL
// module-keyed knob — modules aren't section-keyed, so there is no
// canActOnSection (the landing_mode precedent at api/admin/settings/landing):
// any admin scope may adjust it — an explicit plan decision, flagged to Peng.
//
// POST accepts any settings that make sense (E_eff caps an over-ambitious
// ladder honestly) and rejects only nonsense: expected_samples outside 1..50,
// override outside 1..200 (null = use the seed's required_count) → 400
// bad_settings. An unknown module_id is also bad_settings.

export async function GET(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    return json({ ok: true, rows: await listSampleSettings() });
  });
}

function isIntIn(v: unknown, lo: number, hi: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      module_id?: unknown;
      sample_size_override?: unknown;
      expected_samples?: unknown;
    } | null;
    if (
      !body ||
      typeof body.module_id !== "string" ||
      !isIntIn(body.expected_samples, 1, 50) ||
      !(body.sample_size_override === null || isIntIn(body.sample_size_override, 1, 200))
    ) {
      return errorJson("bad_settings", 400);
    }
    const row = await updateSampleSettings(body.module_id, {
      sample_size_override: body.sample_size_override,
      expected_samples: body.expected_samples,
    });
    if (!row) return errorJson("bad_settings", 400); // unknown module
    return json({ ok: true, row });
  });
}
