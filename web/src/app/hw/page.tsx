import HomeworkView from "@/components/hw/HomeworkView";

export const dynamic = "force-dynamic";

// /hw — this week's homework: the shared course repo (clone command + View on
// GitHub + Download ZIP), instructions, and due items. Calendar link at the
// top. Gated inline: signed out renders the shared SignInCard (the URL never
// changes). Alias: /homework redirects.
export default function HwPage() {
  return (
    <div className="container hw-area hw-page">
      <HomeworkView />
    </div>
  );
}
