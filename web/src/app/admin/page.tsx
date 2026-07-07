import AdminShell from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";

// /admin — instructor console (plan §3/§6): the admin login card + the
// six-tab bar (Live Class is the default tab), all tabs live.
export default function AdminPage() {
  return (
    <div className="container admin-area">
      <AdminShell />
    </div>
  );
}
