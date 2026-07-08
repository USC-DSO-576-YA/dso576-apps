import ProjectorView from "@/components/admin/ProjectorView";

export const dynamic = "force-dynamic";

// /admin/projector — the anonymous projected view of the live in-class
// question (counts + tally bars only; never a student name or response text).
// Auth is enforced by the API (requireAdmin + section scope, same pattern as
// /admin/student/[id]); signed-out visitors get a pointer to /admin.
export default async function ProjectorPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const { section } = await searchParams;
  return <ProjectorView initialSection={section ?? null} />;
}
