import StudentApp from "@/components/StudentApp";

export const dynamic = "force-dynamic";

// Student entry point. v2 is module-less: the student's access code resolves their
// section and the section's current quiz (or a debug pin). Legacy ?module= is ignored.
export default function Page() {
  return (
    <main className="container">
      <StudentApp />
    </main>
  );
}
