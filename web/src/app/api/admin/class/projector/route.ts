import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection, scopedSections } from "@/lib/core/sections";
import { getLiveSession, listSubmissionsWithAccounts } from "@/lib/class/sessions";
import { computeFieldTallies, countedSubmissions } from "@/lib/class/tally";
import type { SessionRow } from "@/lib/class/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/class/projector?section=<id> — ONE poll payload for the
// anonymous projector view (/admin/projector): the live session's prompt +
// fields, a response count, and anonymous per-choice tallies computed
// server-side (lib/class/tally). ADMIN-ONLY on purpose: fields carry
// correct_choice so the projector's explicit "Reveal answer" toggle can
// highlight it — this payload must never be served to a student route.
// NO student names or response text ever appear here (the tally is counts
// only), and preview submissions count nowhere (monitor rule).
//
// Without ?section, defaults to the caller's first in-scope section with a
// live question (else their first section) so the projector boots straight
// into the running question.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const requested = req.nextUrl.searchParams.get("section") ?? "";

    const now = Date.now();
    const sections = await scopedSections(admin.scope);

    let sectionId: string | null = null;
    let session: SessionRow | null = null;
    if (requested) {
      if (!(await canActOnSection(admin.scope, requested))) {
        return errorJson("forbidden", 403);
      }
      sectionId = requested;
      session = await getLiveSession(now, sectionId);
    } else {
      // Default pick: the first in-scope section with a live question wins;
      // otherwise the first in-scope section (calm "No live question" screen).
      for (const s of sections) {
        const live = await getLiveSession(now, s.id);
        if (live) {
          sectionId = s.id;
          session = live;
          break;
        }
      }
      if (!sectionId) sectionId = sections[0]?.id ?? null;
    }

    const base = {
      ok: true as const,
      server_now: new Date(now).toISOString(),
      section_id: sectionId,
      sections: sections.map((s) => ({ id: s.id, label: s.label })),
    };
    if (!session) return json({ ...base, live: null });

    const subs = await listSubmissionsWithAccounts(session.id);
    return json({
      ...base,
      live: {
        session_id: session.id,
        title: session.question_title,
        prompt: session.question_prompt,
        inputs: session.inputs,
        label: session.label,
        opened_at: session.opened_at,
        closes_at: session.closes_at,
        // Non-preview submission rows (draft or finalized) = "N responded",
        // the same rule as the live monitor's submitted_count.
        responded: countedSubmissions(subs).length,
        // Anonymous per-field tallies; mcq entries include correct_choice
        // for the explicit "Reveal answer" toggle (admin-only payload).
        fields: computeFieldTallies(session.fields, subs),
      },
    });
  });
}
