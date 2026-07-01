import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { getOpenSessionRow, upsertSubmission } from "@/lib/sessions";
import { validateSubmission } from "@/lib/live";
import { resolveCode, getSectionInfo } from "@/lib/quizClient";
import { sectionDisplayLabel } from "@/lib/sections";
import { allow, clientIp } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024; // payload cap (primary abuse guard)

// POST /api/submit — autosaves / finalizes the AUTHENTICATED student's response.
//   body: { responses: { fieldId: text-or-choiceId }, finalize? }
// Identity comes from the icw_session cookie (access_code_id + section_id), NOT a
// typed name (§3.3). The submission is keyed on access_code_id; `cohort` is
// backfilled from the section's display label (§2.4).
export async function POST(req: NextRequest) {
  return guard(async () => {
    // Best-effort burst throttle (see ratelimit.ts caveat on serverless).
    if (!allow(clientIp(req.headers))) return errorJson("rate_limited", 429);

    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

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

    // Section drives which live question the student is answering. Prefer the
    // cached cookie value; fall back to a fresh resolve if it's missing.
    let sectionId = session.section_id;
    if (!sectionId) {
      const resolved = await resolveCode({ access_code_id: session.access_code_id });
      sectionId = resolved?.section_id;
    }
    if (!sectionId) return errorJson("no_section", 409);

    const now = Date.now();
    const live = await getOpenSessionRow(sectionId);
    if (!live) return errorJson("closed", 409);

    const v = validateSubmission(live, body as Record<string, unknown>, now);
    if (!v.ok) return errorJson(v.error, v.error === "closed" ? 409 : 400);

    // Student id (for the CSV) is cached in the cookie from login; fall back to a
    // fresh resolve only if it's absent. The section's cohort label comes from
    // the (cached) section list — see fetchSections().
    let studentId = session.student_id || null;
    if (!studentId) {
      const resolved = await resolveCode({ access_code_id: session.access_code_id });
      studentId = resolved?.student_id || null;
    }
    const info = await getSectionInfo(sectionId);
    const cohort = info ? sectionDisplayLabel(info) : sectionId;

    // Identity is the access code: one submission per student per session.
    const saved = await upsertSubmission({
      session_id: live.id,
      student_name: studentId ?? session.access_code_id,
      name_key: session.access_code_id,
      identity_key: session.access_code_id,
      student_id: studentId,
      email: null,
      cohort,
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
