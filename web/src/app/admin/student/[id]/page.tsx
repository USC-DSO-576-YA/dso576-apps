import StudentDossier from "@/components/admin/StudentDossier";

export const dynamic = "force-dynamic";

// /admin/student/[id] — the office-hours dossier page (plan §6), reachable by
// URL now; phase 7's Roster tab links names here. Auth is enforced by the API
// (requireAdmin + section scope); signed-out visitors get a pointer to /admin.
export default async function AdminStudentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="container admin-area">
      <StudentDossier studentId={id} />
    </div>
  );
}
