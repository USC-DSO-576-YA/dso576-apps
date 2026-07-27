import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { getSectionLabel } from "@/lib/core/sections";
import { getModuleById } from "@/lib/quiz/attempt";
import { healSectionQuiz } from "@/lib/quiz/advance";
import { quizHeading } from "@/lib/quiz/quizzes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/auth/me — session cookie → identity (or 401). Adds the section's
// display label for the top-bar menu, plus the active quiz's human heading
// ("Quiz N — Title") so the landing card never prints a raw module UUID.
// (Route-layer composition: core + lib/quiz meet here, per the layer rules.)
// NEVER includes the raw access code — the app never shows a student their code
// (the admin console's masked Reveal is the only place a code is ever displayed).
export async function GET(req: NextRequest) {
  return guard(async () => {
    let identity = await requireAccount(req);

    // Same lazy self-heal as /api/quiz/attempt and /api/hw: /me's week
    // reminder and the top-bar quiz label render from active_quiz, so the
    // hottest identity read must not show a stale week just because the
    // imprecise Hobby cron hasn't fired. Cheap when in-sync (two indexed
    // point reads); forward-only; failure never breaks sign-in state.
    if (!identity.is_preview) {
      const healed = await healSectionQuiz(identity.section_id).catch((e) => {
        console.error("[heal] auth/me self-heal failed:", e);
        return null;
      });
      // Refresh only if the identity was FOLLOWING the section's (stale)
      // module — a pinned module is left alone.
      if (healed && identity.active_module_id === healed.from_module_id) {
        identity = { ...identity, active_module_id: healed.to_module_id };
      }
    }

    // The label/heading lookups are COSMETIC — if they fail, degrade them to
    // null rather than 500 the whole identity (a 500 here makes every page
    // treat a signed-in student as signed out).
    let section_label: string | null = null;
    let active_quiz: { quiz_number: number; heading: string } | null = null;
    try {
      const [label, activeModule] = await Promise.all([
        identity.section_id ? getSectionLabel(identity.section_id) : Promise.resolve(null),
        identity.active_module_id
          ? getModuleById(identity.active_module_id)
          : Promise.resolve(null),
      ]);
      section_label = label;
      active_quiz = activeModule
        ? {
            quiz_number: activeModule.quiz_number,
            heading: quizHeading(activeModule.quiz_number, activeModule.label),
          }
        : null;
    } catch {
      // degrade to nulls — identity is what matters here
    }
    return json({ ok: true, identity, section_label, active_quiz });
  });
}
