import MePage from "@/components/me/MePage";

export const dynamic = "force-dynamic";

// /me — the student HOME page: the account card (the handle; the code is
// never shown in-app) first,
// then any instructor note, the check-in widget, the one-line week/session
// reminder, and past progress (quizzes, in-class work). The in-app profile
// survey moved out of the app (the Pre-Course Survey); shared clone repos live on /hw. Gated inline:
// signed out renders the shared SignInCard (the URL never changes).
export default function Me() {
  return (
    <div className="container me-area">
      <MePage />
    </div>
  );
}
