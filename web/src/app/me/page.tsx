import MePage from "@/components/me/MePage";

export const dynamic = "force-dynamic";

// /me — the student HOME page (Peng, 2026-07-06 restructure): check-in first,
// then the one-line week/session reminder, then past progress (quizzes,
// in-class work, repos). The profile form lives at /profile now. Gated inline:
// signed out renders the shared SignInCard (the URL never changes).
export default function Me() {
  return (
    <div className="container me-area">
      <MePage />
    </div>
  );
}
