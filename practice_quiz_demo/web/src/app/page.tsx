import StudentApp from "@/components/StudentApp";

export const dynamic = "force-dynamic";

// Student entry point: /?module=<slug>. The module slug (e.g. "week1",
// "vibe-coding", "module3") is the only thing the server hands the client;
// everything else flows through the cookie-authed API. The slug equals the data
// file prefix — adding a module never touches this page.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ module?: string }>;
}) {
  const sp = await searchParams;
  const moduleSlug = (sp.module ?? "").trim();

  if (!moduleSlug) {
    return (
      <main className="container">
        <div className="card">
          <h1>This link is invalid</h1>
          <p className="muted">
            The quiz link needs a module, e.g. <code>?module=week1</code>. Please
            use the link from your feedback email.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="container">
      <StudentApp moduleSlug={moduleSlug} />
    </main>
  );
}
