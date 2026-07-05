import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { supabaseConfigured } from "@/lib/supabase";
import { getStudentByEmail } from "@/lib/students";
import { ensureAccessCode } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/my-code { email, github_username, section } -> { code } | { code: null }
//
// Returns a RETURNING student's OWN access code so the setup page can show it on
// load (top bar + completion card + account box) WITHOUT them re-submitting the
// link form. Read-only — no upsert. Same gate as the code release in
// /api/profile ("show but gate it"): the caller must re-present the student's
// GitHub username (and section, when the record has one) matching the stored
// record. Never a bare email-only lookup, so a stranger who only knows a USC
// email still can't harvest the code (S1).
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!supabaseConfigured()) return errorJson("not_configured", 503);
    const body = (await req.json().catch(() => null)) as
      | { email?: unknown; github_username?: unknown; section?: unknown }
      | null;
    const email = body && typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const github =
      body && typeof body.github_username === "string"
        ? body.github_username.trim().replace(/^@/, "").toLowerCase()
        : "";
    const section = body && typeof body.section === "string" ? body.section.trim() : "";
    if (!email || !github) return json({ code: null });

    const student = await getStudentByEmail(email);
    if (!student) return json({ code: null });

    const ghMatch = (student.github_username ?? "").toLowerCase() === github;
    // Enforce section only when the record actually has one (mirrors /api/profile).
    const secMatch = !student.section_id || student.section_id === section;
    if (!ghMatch || !secMatch) return json({ code: null });

    const code = await ensureAccessCode(email);
    return json({ code: code ?? null });
  });
}
