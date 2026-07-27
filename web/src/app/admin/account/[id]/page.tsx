import AccountDossier from "@/components/admin/AccountDossier";

export const dynamic = "force-dynamic";

// /admin/account/[id] — the office-hours dossier page (plan §6), reachable by
// URL now; phase 7's Roster tab links names here. Auth is enforced by the API
// (requireAdmin + section scope); signed-out visitors get a pointer to /admin.
export default async function AdminAccountPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="container admin-area">
      <AccountDossier accountId={id} />
    </div>
  );
}
