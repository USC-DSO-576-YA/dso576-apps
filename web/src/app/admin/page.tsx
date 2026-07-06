import AdminShell from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";

// /admin — instructor console (plan §3/§6). Phase-5 MINIMAL SHELL: the admin
// login card + the six-tab bar with ONLY the Homework tab live (week grid,
// copy-to-sections, §6a provisioning). The remaining tabs land in phase 7,
// when Live Class also becomes the default tab.
export default function AdminPage() {
  return (
    <div className="container admin-area">
      <AdminShell />
    </div>
  );
}
