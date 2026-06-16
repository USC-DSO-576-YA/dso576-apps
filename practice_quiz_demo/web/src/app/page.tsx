import StudentApp from "@/components/StudentApp";

export const dynamic = "force-dynamic";

// Student entry point: /?week=N. The week id is the only thing the server needs
// to hand the client; everything else flows through the cookie-authed API.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const sp = await searchParams;
  const weekRaw = sp.week;
  const week = weekRaw !== undefined ? Number(weekRaw) : NaN;

  if (weekRaw === undefined || !Number.isInteger(week)) {
    return (
      <main className="container">
        <div className="card">
          <h1>This link is invalid</h1>
          <p className="muted">
            The quiz link needs a week, e.g. <code>?week=1</code>. Please use the
            link from your feedback email.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="container">
      <StudentApp week={week} />
    </main>
  );
}
