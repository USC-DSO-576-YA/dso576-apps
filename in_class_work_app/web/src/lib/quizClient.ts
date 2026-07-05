// HTTP client for the READ-SHARED CORE owned by the quiz app (§3.4). The
// in-class app NEVER reads non-`icw_` tables directly; instead it calls the quiz
// app's endpoints over HTTP:
//   * POST {quizAppUrl}/api/resolve-code { code | access_code_id }
//        -> { access_code_id, student_id, section_id }
//   * GET  {quizAppUrl}/api/sections
//        -> { instructors, sections }
// This preserves the "never touch another app's tables" isolation invariant.
import { COURSE_APPS } from "./courseApps";
import type { SectionInfo } from "./sections";

/** The quiz app's base URL — single-sourced from the canonical app list. */
export function quizAppBaseUrl(): string {
  const app = COURSE_APPS.find((a) => a.key === "practice");
  if (!app) throw new Error("quiz app ('practice') missing from COURSE_APPS");
  return app.href.replace(/\/+$/, "");
}

export interface ResolvedCode {
  access_code_id: string;
  student_id: string;
  section_id: string;
}

/**
 * Resolve a student's identity + section via the quiz app (the authoritative
 * resolver). Primary key is the raw `code` (direct code entry); an
 * `access_code_id` is also sent so the hand-off path — which only carries the
 * access_code_id, never the raw code — can resolve its section too. Returns null
 * on any non-2xx / malformed response so callers fail closed.
 */
export async function resolveCode(input: { code?: string; access_code_id?: string }): Promise<ResolvedCode | null> {
  const body: Record<string, string> = {};
  if (input.code && input.code.trim()) body.code = input.code.trim();
  if (input.access_code_id) body.access_code_id = input.access_code_id;
  if (!body.code && !body.access_code_id) return null;

  try {
    const res = await fetch(`${quizAppBaseUrl()}/api/resolve-code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const d = (await res.json()) as Partial<ResolvedCode>;
    if (typeof d.access_code_id !== "string" || typeof d.section_id !== "string") return null;
    return {
      access_code_id: d.access_code_id,
      student_id: typeof d.student_id === "string" ? d.student_id : "",
      section_id: d.section_id,
    };
  } catch {
    return null;
  }
}

/**
 * Fetch the full section list from the quiz app (the loadRealSections() home).
 * The section list is effectively static during a term, so we let Next cache it
 * briefly (revalidate) — this keeps the autosave-heavy submit path (which needs
 * the section's cohort label) from hammering the quiz app on every keystroke.
 */
export async function fetchSections(): Promise<SectionInfo[]> {
  try {
    const res = await fetch(`${quizAppBaseUrl()}/api/sections`, { next: { revalidate: 300 } });
    if (!res.ok) return [];
    const d = (await res.json()) as { sections?: unknown };
    if (!Array.isArray(d.sections)) return [];
    return d.sections
      .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
      .map((s) => ({
        id: String(s.id),
        label: typeof s.label === "string" ? s.label : String(s.id),
        instructor_id: typeof s.instructor_id === "string" ? s.instructor_id : null,
        instructor_name: typeof s.instructor_name === "string" ? s.instructor_name : null,
        meeting_days: typeof s.meeting_days === "string" ? s.meeting_days : null,
        meeting_time: typeof s.meeting_time === "string" ? s.meeting_time : null,
        enrollment_open: typeof s.enrollment_open === "boolean" ? s.enrollment_open : undefined,
      }));
  } catch {
    return [];
  }
}

/** Resolve one section's info by id (for ownership checks). */
export async function getSectionInfo(sectionId: string): Promise<SectionInfo | null> {
  const all = await fetchSections();
  return all.find((s) => s.id === sectionId) ?? null;
}

/**
 * Fetch a signed-in student's OWN raw access code from the quiz app (which owns
 * the shared `access_codes` table). Server-to-server only: authorised with the
 * shared SESSION_SECRET, which the browser never sees. Lets the in-class top bar
 * show the code even when the student arrived via an SSO hand-off (whose token
 * carries only the opaque access_code_id, never the raw code). Fails closed.
 */
export async function fetchCodeById(accessCodeId: string): Promise<string | null> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || !accessCodeId) return null;
  try {
    const res = await fetch(`${quizAppBaseUrl()}/api/code-by-id`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-key": secret },
      body: JSON.stringify({ access_code_id: accessCodeId }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const d = (await res.json()) as { code?: unknown };
    return typeof d.code === "string" ? d.code : null;
  } catch {
    return null;
  }
}
