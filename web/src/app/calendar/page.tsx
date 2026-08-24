import CalendarView from "@/components/hw/CalendarView";

export const dynamic = "force-dynamic";

// /calendar — the student's OWN section's calendar (plan §3): Unit · Session ·
// Date · Quiz & What's Due, unit rows visually grouped like the syllabus PDF's
// merged cells, current week highlighted, phone-friendly (no horizontal page
// scroll). Gated inline with the shared SignInCard.
export default function CalendarPage() {
  return (
    <div className="container hw-area hw-page">
      <CalendarView />
    </div>
  );
}
