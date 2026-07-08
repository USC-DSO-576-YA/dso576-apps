import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { provisionSectionWeek } from "@/lib/hw/homework";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// GitHub provisioning does real API round-trips with retry backoff (~4 calls +
// up to ~12s backoff per student) — give the chunk the full minute.
export const maxDuration = 60;

// Unprovisioned students attempted per call. Sized so a worst-case chunk
// (every student needs GitHub calls + backoff) still fits inside maxDuration;
// the admin client loops until { done: true }.
const PROVISION_CHUNK = 15;

// POST /api/admin/hw/provision { section_id, quiz_number } — the §6a
// "Provision week NN" button (the normal path; provision_week.py is the power
// path writing the SAME cw_repos rows). requireAdmin first; scope enforced
// inside provisionSectionWeek; per-student report incl. skipped comes back,
// CHUNKED: up to PROVISION_CHUNK unprovisioned students per call, with
// { done, remaining } so the client keeps calling until the section is done.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      quiz_number?: unknown;
    } | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    const quizNumber = Number(body?.quiz_number);
    if (!sectionId || !Number.isInteger(quizNumber)) return errorJson("bad_request", 400);

    const result = await provisionSectionWeek(admin.scope, sectionId, quizNumber, {
      limit: PROVISION_CHUNK,
    });
    return json({ ok: true, ...result });
  });
}
