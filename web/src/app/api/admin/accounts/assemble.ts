import { scopedSections, type RealSection } from "@/lib/core/sections";
import { listRosterAccounts, type RosterAccount } from "@/lib/core/accounts";
import type { AdminScope } from "@/lib/core/sections";
import {
  inClassRate,
  loadClassParticipation,
} from "@/lib/class/participation";
import {
  committedByAccountModule,
  currentModuleBySection,
  type SectionQuizInfo,
} from "@/lib/quiz/participation";
import { latestCheckins, type CheckinFeedRow } from "@/lib/me/checkins";

// Roster assembly (plan §6). THIS FILE is where the cross-area composition
// happens, on purpose — the same pattern as the phase-6 dossier route: the
// roster row needs core (students/codes/repos) AND lib/class (in-class rate)
// AND lib/quiz (current-quiz committed) AND lib/me (latest check-in), and
// feature areas must never import each other (the layer guard). route.ts and
// export/route.ts both call assembleRoster; the participation math itself is
// the pure buildRosterRows below (unit-tested in participation.test.ts).
//
// DECIDED (plan §6): TWO plain sortable columns, NO composite score —
//   In-class = submissions ÷ sessions held for their section (whole term;
//              zero-sessions guard → null, shown as "—")
//   Quiz     = committed items on the section's CURRENT quiz (vs required)

export interface RosterApiRow extends RosterAccount {
  section_label: string | null;
  instructor_name: string | null;
  checkin: {
    status: string;
    message: string | null;
    created_at: string;
  } | null;
  in_class: {
    submitted: number;
    held: number;
    rate: number | null; // null = no sessions held yet (never NaN)
  };
  quiz: {
    quiz_number: number | null; // null = section has no current quiz
    committed: number;
    required: number | null;
  };
}

export interface RosterSectionInfo {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
  enrollment_open: boolean;
  current_quiz: number | null;
}

/** Pure participation merge — both columns, incl. the zero-sessions guard. */
export function buildRosterRows(
  students: RosterAccount[],
  sections: RealSection[],
  heldBySection: Map<string, number>,
  submittedByAccount: Map<string, Map<string, number>>,
  currentModule: Map<string, SectionQuizInfo | null>,
  committedByAccount: Map<string, Map<string, number>>,
  checkins: CheckinFeedRow[]
): RosterApiRow[] {
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const checkinByAccount = new Map(checkins.map((c) => [c.account_id, c]));

  return students.map((st) => {
    const section = st.section_id ? sectionById.get(st.section_id) ?? null : null;
    const held = st.section_id ? heldBySection.get(st.section_id) ?? 0 : 0;
    const submitted = st.section_id
      ? submittedByAccount.get(st.id)?.get(st.section_id) ?? 0
      : 0;
    const quizInfo = st.section_id ? currentModule.get(st.section_id) ?? null : null;
    const committed = quizInfo
      ? committedByAccount.get(st.id)?.get(quizInfo.module_id) ?? 0
      : 0;
    const checkin = checkinByAccount.get(st.id) ?? null;

    return {
      ...st,
      section_label: section?.label ?? null,
      instructor_name: section?.instructor_name ?? null,
      checkin: checkin
        ? {
            status: checkin.status,
            message: checkin.message,
            created_at: checkin.created_at,
          }
        : null,
      in_class: { submitted, held, rate: inClassRate(submitted, held) },
      quiz: {
        quiz_number: quizInfo?.quiz_number ?? null,
        committed,
        required: quizInfo?.required_count ?? null,
      },
    };
  });
}

export interface AssembledRoster {
  sections: RosterSectionInfo[];
  rows: RosterApiRow[];
}

/** The scope-filtered roster with participation + check-in summaries. */
export async function assembleRoster(scope: AdminScope): Promise<AssembledRoster> {
  const sections = await scopedSections(scope);
  const students = await listRosterAccounts(scope);
  const accountIds = students.map((s) => s.id);

  const [classPart, committed, currentModule, checkins] = await Promise.all([
    loadClassParticipation(accountIds),
    committedByAccountModule(accountIds),
    currentModuleBySection(),
    latestCheckins(scope),
  ]);

  const rows = buildRosterRows(
    students,
    sections,
    classPart.held_by_section,
    classPart.submitted_by_account,
    currentModule,
    committed,
    checkins
  );

  return {
    sections: sections.map((s) => ({
      id: s.id,
      label: s.label,
      instructor_id: s.instructor_id,
      instructor_name: s.instructor_name,
      enrollment_open: s.enrollment_open,
      current_quiz: currentModule.get(s.id)?.quiz_number ?? null,
    })),
    rows,
  };
}
