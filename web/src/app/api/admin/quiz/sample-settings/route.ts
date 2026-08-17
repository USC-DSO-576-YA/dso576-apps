import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { listSampleSettings, updateSampleSettings } from "@/lib/quiz/sampleSettings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET/POST /api/admin/quiz/sample-settings — per-quiz sample sizing (the
// SAMPLE_QUIZZES_PLAN "Admin control" card): each module's runtime knobs
// (sample_size_override, expected_samples) plus the computed S / supported /
// E_eff / R via lib/quiz/samples. requireAdmin FIRST.
//
// SCOPED BY MODULE OWNER (202618/202620). This was once a deliberately global
// knob, which was fine while one module served the whole course. Now that each
// instructor owns their own banks, the scope is threaded into both calls: an
// instructor sees and retunes only THEIR variants, super-admin sees all. An
// out-of-scope module_id reads back as bad_settings (indistinguishable from
// unknown — it should not confirm another instructor's module exists).
//
// POST accepts any settings that make sense (E_eff caps an over-ambitious
// ladder honestly) and rejects only nonsense: expected_samples outside 1..50,
// override outside 1..200 (null = use the seed's required_count) → 400
// bad_settings. An unknown module_id is also bad_settings.

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    return json({ ok: true, rows: await listSampleSettings(admin.scope) });
  });
}

function isIntIn(v: unknown, lo: number, hi: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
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
    const row = await updateSampleSettings(
      body.module_id,
      {
        sample_size_override: body.sample_size_override,
        expected_samples: body.expected_samples,
      },
      admin.scope
    );
    // Unknown OR out-of-scope — deliberately the same answer, so this never
    // confirms the existence of another instructor's module.
    if (!row) return errorJson("bad_settings", 400);
    return json({ ok: true, row });
  });
}
