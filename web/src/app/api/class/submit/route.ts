import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { getOpenSessionRow, upsertSubmission } from "@/lib/class/sessions";
import { validateSubmission } from "@/lib/class/live";
import { allow } from "@/lib/core/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024; // payload cap (primary abuse guard)

// POST /api/class/submit — autosaves / finalizes the AUTHENTICATED student's
// response. body: { responses: { fieldId: text-or-choiceId }, finalize? }
// Identity comes from the dso_session cookie; the submission is keyed on
// account_id (NEW icw_submissions shape) — one row per student per session.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);

    // Best-effort burst throttle (see core/ratelimit.ts caveat on serverless),
    // keyed per STUDENT, not per IP — a whole classroom shares one NAT'd IP, so
    // an IP key would let one autosave burst rate-limit everyone in the room.
    if (!allow(`student:${identity.account_id}`)) {
      return errorJson("rate_limited", 429);
    }

    // Payload size cap — the real defense for a write endpoint.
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

    // The student's section drives which live question they're answering.
    if (!identity.section_id) return errorJson("no_section", 409);

    const now = Date.now();
    const live = await getOpenSessionRow(identity.section_id);
    if (!live) return errorJson("closed", 409);

    const v = validateSubmission(live, body as Record<string, unknown>, now);
    if (!v.ok) return errorJson(v.error, v.error === "closed" ? 409 : 400);

    const saved = await upsertSubmission({
      session_id: live.id,
      account_id: identity.account_id,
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
