import { Header, Footer } from "@/components/Chrome";
import { AdminApp } from "@/components/AdminApp";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Admin · DSO-576 Setup",
  robots: { index: false, follow: false },
};

// Professor admin. Auth is enforced by the /api/admin/* routes (the client
// AdminApp self-gates: it shows the sign-in form when /api/admin/roster 401s),
// so this page is a thin shell.
export default function AdminPage() {
  return (
    <>
      <Header />
      <main className="container">
        <div className="page-head">
          <h1>Roster admin</h1>
          <p className="muted">
            The full student roster with access codes, GitHub/repo state, and a participation
            summary across the quiz and in-class apps. Edit names/emails/GitHub inline, mint access
            codes, and export everything to CSV.
          </p>
        </div>
        <AdminApp />
      </main>
      <Footer />
    </>
  );
}
