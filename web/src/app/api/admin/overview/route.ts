import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { scopedSections, scopedSectionIds } from "@/lib/core/sections";
import { listRosterAccounts } from "@/lib/core/accounts";
import { currentModuleBySection } from "@/lib/quiz/participation";
import { getCronHealth, listQuizChanges } from "@/lib/quiz/advance";
import { loadQuizStatus } from "@/lib/quiz/adminStatus";
import { listSessions } from "@/lib/class/sessions";
import { latestCheckins } from "@/lib/me/checkins";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/overview — the Overview tab's one read (plan §6):
//   - headline counts: students, sections (with enrollment lock state +
//     current quiz), sessions held today (Pacific)
//   - the CHECK-INS FEED: latest check-in per student (who/status/message/
//     when), newest first, scope-filtered (lib/me.latestCheckins), struggling
//     highlighted client-side
//   - OPS HEALTH: the advance-sections cron heartbeat (cron_health), the last
//     5 quiz_change_log rows (scope-filtered), and any section flagged
//     schedule_unresolvable (reuses lib/quiz/adminStatus — never duplicated)
//
// Cross-area composition lives HERE in the route layer (dossier pattern):
// core (sections/students) + lib/quiz (current quiz) + lib/class (sessions)
// + lib/me (check-ins) — feature areas never import each other.
// requireAdmin FIRST; every read below is scope-filtered.

function pacificDay(iso: string | Date): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);

    const [sections, sectionIds] = await Promise.all([
      scopedSections(admin.scope),
      scopedSectionIds(admin.scope),
    ]);
    const [students, currentModule, sessions, checkins, cron, changes, quizStatus] =
      await Promise.all([
        listRosterAccounts(admin.scope),
        currentModuleBySection(),
        listSessions(sectionIds),
        latestCheckins(admin.scope),
        getCronHealth("advance-sections"),
        listQuizChanges(sectionIds, 5),
        loadQuizStatus(admin.scope),
      ]);

    const countBySection = new Map<string, number>();
    for (const s of students) {
      if (!s.section_id) continue;
      countBySection.set(s.section_id, (countBySection.get(s.section_id) ?? 0) + 1);
    }

    const today = pacificDay(new Date());
    const sessionsToday = sessions.filter((s) => pacificDay(s.opened_at) === today);

    const labelById = new Map(sections.map((s) => [s.id, s.label]));

    return json({
      ok: true,
      scope: admin.scope,
      accounts_total: students.length,
      sessions_today: sessionsToday.length,
      live_now: sessionsToday.filter((s) => s.closed_at === null).length,
      sections: sections.map((s) => ({
        id: s.id,
        label: s.label,
        instructor_name: s.instructor_name,
        enrollment_open: s.enrollment_open,
        current_quiz: currentModule.get(s.id)?.quiz_number ?? null,
        account_count: countBySection.get(s.id) ?? 0,
      })),
      checkins,
      ops: {
        cron, // advance-sections heartbeat (null = never reported)
        changes: changes.map((c) => ({
          ...c,
          section_label: c.section_id ? (labelById.get(c.section_id) ?? c.section_id) : null,
        })),
        // Sections whose schedule can't resolve NEVER auto-advance (cron or heal).
        unresolvable: quizStatus.rows
          .filter((r) => r.schedule_unresolvable)
          .map((r) => r.label),
      },
    });
  });
}
