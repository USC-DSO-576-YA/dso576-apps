import MePage from "@/components/me/MePage";

export const dynamic = "force-dynamic";

// /me — the student homepage (plan §3): profile, check-ins, full history of
// past quizzes / in-class work, and the Repos section. Gated inline: signed
// out renders the shared SignInCard (the URL never changes).
export default function Me() {
  return (
    <div className="container me-area">
      <MePage />
    </div>
  );
}
