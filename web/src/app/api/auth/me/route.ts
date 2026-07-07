import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { getSectionLabel } from "@/lib/core/sections";
import { getModuleById } from "@/lib/quiz/attempt";
import { quizHeading } from "@/lib/quiz/quizzes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/auth/me — session cookie → identity (or 401). Adds the section's
// display label for the top-bar menu, plus the active quiz's human heading
// ("Quiz N — Title") so the landing card never prints a raw module UUID.
// (Route-layer composition: core + lib/quiz meet here, per the layer rules.)
// NEVER includes the raw access code (that's /api/auth/my-code, fetched only
// on explicit click).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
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
