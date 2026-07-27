import { getModuleById } from "@/lib/quiz/attempt";
import type { PreviewAccount } from "@/lib/core/preview";

// Route-layer composition (dossier pattern): core/preview supplies the raw
// preview-student row; lib/quiz resolves its module ids to quiz numbers for
// the admin control's current-state line. Feature areas never import each
// other — this file is the sanctioned meeting point.

export interface PreviewStateBody {
  owner: string;
  account_id: string;
  handle: string;
  section_id: string | null;
  section_label: string | null;
  /** Quiz override (pinned_module_id) as a quiz number; null = follow section. */
  pinned_quiz_number: number | null;
  /** The section's current quiz number; null = no section / no quiz set. */
  section_quiz_number: number | null;
  /** What the preview student actually sees (pin wins — core/identity rule). */
  effective_quiz_number: number | null;
}

export async function assemblePreviewState(
  student: PreviewAccount
): Promise<PreviewStateBody> {
  const [pinned, sectionModule] = await Promise.all([
    student.pinned_module_id ? getModuleById(student.pinned_module_id) : Promise.resolve(null),
    student.section_module_id ? getModuleById(student.section_module_id) : Promise.resolve(null),
  ]);
  const pinnedQuiz = pinned?.quiz_number ?? null;
  const sectionQuiz = sectionModule?.quiz_number ?? null;
  return {
    owner: student.preview_owner,
    account_id: student.account_id,
    handle: student.handle,
    section_id: student.section_id,
    section_label: student.section_label,
    pinned_quiz_number: pinnedQuiz,
    section_quiz_number: sectionQuiz,
    effective_quiz_number: pinnedQuiz ?? sectionQuiz,
  };
}
