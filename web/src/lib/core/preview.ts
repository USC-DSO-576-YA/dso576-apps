import { getServiceClient } from "../db";
import { HttpError } from "../http";
import { INSTRUCTOR_IDS, isInstructorId, type InstructorId } from "./instructors";

// Instructor PREVIEW students (development/shared/PREVIEW_MODE_PLAN.md +
// development/log/2026-07-07-preview-mode.md). Two persistent `students` rows
// — one per instructor — flagged by `preview_owner` ('ps' | 'ya', UNIQUE, FK →
// instructors). Code derives is_preview = (preview_owner IS NOT NULL); this
// deliberately deviates from the plan doc's `is_preview boolean` so the scope →
// row lookup is unambiguous (the owner IS the key; no name conventions).
//
// A preview student can do everything a real student can (drafts, commits,
// real LLM eval, live-class submissions, check-ins). It is EXCLUDED from every
// count/roster/export (grep is_preview / preview_owner for the sites) and
// marked "(preview)" where monitors deliberately show it.
//
// DELIBERATELY NO SCOPE RESTRICTION on the target section (Peng, 2026-07-06):
// either instructor may point their preview student at ANY existing section —
// including the other instructor's — to see exactly what those students see.

// Preview owners ARE the instructors — one preview row per id in
// core/instructors.ts INSTRUCTOR_IDS (the migration seeds a row per id).
export type PreviewOwner = InstructorId;

export const PREVIEW_OWNERS: readonly PreviewOwner[] = INSTRUCTOR_IDS;

export const isPreviewOwner: (v: unknown) => v is PreviewOwner = isInstructorId;

export interface PreviewAccount {
  account_id: string;
  handle: string;
  preview_owner: PreviewOwner;
  section_id: string | null;
  pinned_module_id: string | null; // null = follow the section's current quiz
  section_label: string | null;
  section_module_id: string | null; // the section's current quiz module
}

interface PreviewJoinRow {
  id: string;
  handle: string;
  preview_owner: PreviewOwner;
  section_id: string | null;
  pinned_module_id: string | null;
  sections: { label: string | null; current_module_id: string | null } | null;
}

const PREVIEW_SELECT =
  "id, handle, preview_owner, section_id, pinned_module_id, sections(label, current_module_id)";

function toPreviewAccount(row: PreviewJoinRow): PreviewAccount {
  return {
    account_id: row.id,
    handle: row.handle,
    preview_owner: row.preview_owner,
    section_id: row.section_id ?? null,
    pinned_module_id: row.pinned_module_id ?? null,
    section_label: row.sections?.label ?? null,
    section_module_id: row.sections?.current_module_id ?? null,
  };
}

/**
 * The one preview student for `owner`. The migration guarantees the row exists
 * (unique preview_owner), so a miss is a broken deployment — 500, not 404.
 */
export async function getPreviewAccount(owner: PreviewOwner): Promise<PreviewAccount> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .select(PREVIEW_SELECT)
    .eq("preview_owner", owner)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as unknown as PreviewJoinRow | null;
  if (!row) throw new HttpError(500, "preview_account_missing");
  return toPreviewAccount(row);
}

export interface PreviewConfig {
  /** Target section (ANY existing section — no scope restriction) or null = no section. */
  section_id: string | null;
  /** Quiz override: a modules.id pins the quiz; null = follow the section. */
  module_id: string | null;
}

/**
 * Point the owner's preview student at a section and/or pin its quiz. Both
 * columns are set (this is a "configure", not a patch — the admin control
 * always sends the whole state). A non-null section must EXIST (bad_section
 * otherwise); NULL section is legal ("no section" preview).
 */
export async function configurePreview(
  owner: PreviewOwner,
  config: PreviewConfig
): Promise<PreviewAccount> {
  const db = getServiceClient();

  if (config.section_id !== null) {
    const { data: section, error: sErr } = await db
      .from("sections")
      .select("id")
      .eq("id", config.section_id)
      .maybeSingle();
    if (sErr) throw new Error(sErr.message);
    if (!section) throw new HttpError(400, "bad_section");
  }

  const { data, error } = await db
    .from("accounts")
    .update({ section_id: config.section_id, pinned_module_id: config.module_id })
    .eq("preview_owner", owner)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(500, "preview_account_missing");

  return getPreviewAccount(owner);
}

/**
 * Delete the preview student's attempt for one module so a revised quiz can be
 * previewed fresh. The attempts FK cascade cleans the attempt_items. ONLY that
 * (student, module) attempt is touched — real students' attempts are keyed by
 * their own account_id and can never match.
 */
export async function resetPreviewAttempt(
  owner: PreviewOwner,
  moduleId: string
): Promise<void> {
  const student = await getPreviewAccount(owner);
  const db = getServiceClient();
  const { error } = await db
    .from("attempts")
    .delete()
    .eq("account_id", student.account_id)
    .eq("module_id", moduleId);
  if (error) throw new Error(error.message);
}
