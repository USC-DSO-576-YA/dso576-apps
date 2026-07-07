import QuizApp from "@/components/quiz/QuizApp";

export const dynamic = "force-dynamic";

// /quiz — the practice quiz (plan §3). The page is gated inline: signed out
// renders the shared SignInCard (URL never changes); signed in, the session
// cookie identifies the student and their section's current quiz loads.
export default function QuizPage() {
  return (
    <div className="container work-area quiz-area">
      <QuizApp />
    </div>
  );
}
