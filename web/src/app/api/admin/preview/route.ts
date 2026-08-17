import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin, setAccountSessionCookie } from "@/lib/auth/session";
import {
  configurePreview,
  getPreviewAccount,
} from "@/lib/core/preview";
import { ensurePersonalCode, resolveAccountByCode } from "@/lib/core/identity";
import { getModuleByQuizNumber } from "@/lib/quiz/attempt";
import { QUIZ_COUNT } from "@/lib/quiz/quizzes";
import { resolvePreviewOwner } from "./owner";
import { assemblePreviewState } from "./state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The instructor PREVIEW control (development/log/2026-07-07-preview-mode.md).
//
//   GET  /api/admin/preview[?as=ps|ya] → the caller's preview student's state
//        (scoped: ps/ya get their own row; 'all' picks via ?as, default ps).
//   POST /api/admin/preview { section_id?, quiz_number?, as? } — "Start
//        preview": configure the preview student (any existing section — NO
//        scope restriction, deliberate; quiz_number pins the quiz, null
//        follows the section), mint/reuse its personal code, and set the
//        dso_session cookie so the next student-page load IS the preview
//        student. requireAdmin FIRST on both verbs.

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const owner = resolvePreviewOwner(admin, req.nextUrl.searchParams.get("as") ?? undefined);
    const student = await getPreviewAccount(owner);
    return json({ ok: true, ...(await assemblePreviewState(student)) });
  });
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      quiz_number?: unknown;
      as?: unknown;
    } | null;
    if (!body) return errorJson("bad_body", 400);
    const owner = resolvePreviewOwner(admin, body.as);

    const current = await getPreviewAccount(owner);

    // Section: absent = keep, null = clear, string = set (must exist —
    // configurePreview validates; ANY section is allowed by design).
    let sectionId = current.section_id;
    if ("section_id" in body) {
      if (body.section_id === null) sectionId = null;
      else if (typeof body.section_id === "string" && body.section_id.trim()) {
        sectionId = body.section_id.trim();
      } else return errorJson("bad_section", 400);
    }

    // Quiz override: absent = keep, null = clear the pin (follow the
    // section), 1..13 = pin that quiz's module.
    let moduleId = current.pinned_module_id;
    if ("quiz_number" in body) {
      if (body.quiz_number === null) moduleId = null;
      else {
        const n = Number(body.quiz_number);
        if (!Number.isInteger(n) || n < 1 || n > QUIZ_COUNT) {
          return errorJson("bad_quiz_number", 400);
        }
        const mod = await getModuleByQuizNumber(n, owner);
        if (!mod) return errorJson("unknown_quiz", 400);
        moduleId = mod.id;
      }
    }

    const updated = await configurePreview(owner, {
      section_id: sectionId,
      module_id: moduleId,
    });

    // Sign the ADMIN'S BROWSER in as the preview student (route-layer
    // composition): mint/reuse the personal code, resolve it to the
    // access_code_id the session cookie carries, set dso_session alongside
    // dso_admin. The admin cookie is untouched — /admin keeps working.
    const code = await ensurePersonalCode(updated.account_id);
    const identity = await resolveAccountByCode(code);
    if (!identity) return errorJson("preview_login_failed", 500);

    const res = json({ ok: true, ...(await assemblePreviewState(updated)) });
    setAccountSessionCookie(res, { access_code_id: identity.access_code_id });
    return res;
  });
}
