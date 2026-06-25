import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { getOpenSessionRow, upsertSubmission } from "@/lib/sessions";
import { validateSubmission } from "@/lib/live";
import { resolveIdentity } from "@/lib/roster";
import { cohortLabel } from "@/lib/cohorts";
import { allow, clientIp } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024; // payload cap (primary abuse guard)

// POST /api/submit (public). Autosaves / finalizes a student's response.
//   body: { name, responses: { fieldId: text-or-choiceId }, finalize? }
export async function POST(req: NextRequest) {
  return guard(async () => {
    // Best-effort burst throttle (see ratelimit.ts caveat on serverless).
    if (!allow(clientIp(req.headers))) return errorJson("rate_limited", 429);

    // Payload size cap — the real defense for a public write endpoint.
    const len = Number(req.headers.get("content-length") ?? "0");
    if (len && len > MAX_BODY_BYTES) return errorJson("too_large", 413);
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return errorJson("too_large", 413);

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return errorJson("bad_request", 400);
    }

    const now = Date.now();
    const session = await getOpenSessionRow();
    if (!session) return errorJson("closed", 409);

    const v = validateSubmission(session, body as Record<string, unknown>, now);
    if (!v.ok) return errorJson(v.error, v.error === "closed" ? 409 : 400);

    // Self-entered details from the off-roster "add me" flow (optional). A
    // roster match still overrides these inside resolveIdentity.
    const rawBody = body as Record<string, unknown>;
    const selfEmailRaw = typeof rawBody.email === "string" ? rawBody.email.trim() : "";
    const selfEmail = selfEmailRaw && selfEmailRaw.length <= 200 ? selfEmailRaw : null;
    const selfCohort = cohortLabel(rawBody.cohort);

    const identity = resolveIdentity(v.name, { email: selfEmail, cohort: selfCohort });
    if (!identity.name_key) return errorJson("no_name", 400);

    const saved = await upsertSubmission({
      session_id: session.id,
      student_name: identity.student_name,
      name_key: identity.name_key,
      identity_key: identity.identity_key,
      student_id: identity.student_id,
      email: identity.email,
      cohort: identity.cohort,
      responses: v.responses,
      finalize: v.finalize,
      now,
    });

    return json({
      ok: true,
      finalized: saved.submitted_at != null,
      saved_at: saved.updated_at,
      responses: saved.responses,
    });
  });
}
