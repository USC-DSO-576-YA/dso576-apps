import StudentLive from "@/components/class/StudentLive";

export const dynamic = "force-dynamic";

// /class — the live in-class question (plan §3, no QR overlay). Gated inline:
// signed out renders the shared SignInCard (URL never changes); signed in, the
// session cookie identifies the student and their section's live question
// appears automatically.
export default function ClassPage() {
  return (
    <div className="container work-area class-area">
      <StudentLive />
    </div>
  );
}
