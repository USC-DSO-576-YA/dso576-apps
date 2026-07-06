import HomeworkView from "@/components/hw/HomeworkView";

export const dynamic = "force-dynamic";

// /hw — this week's homework checklist (plan §3): repo to clone (GitHub link
// once provisioned, expected name + "not yet created" note before), how to
// push, due items. Calendar link at the top. Gated inline: signed out renders
// the shared SignInCard (the URL never changes). Alias: /homework redirects.
export default function HwPage() {
  return (
    <div className="container hw-area">
      <HomeworkView />
    </div>
  );
}
