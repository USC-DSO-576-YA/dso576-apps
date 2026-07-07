import ProfilePage from "@/components/me/ProfilePage";

export const dynamic = "force-dynamic";

// /profile — the profile edit form, split out of /me (Peng, 2026-07-06 post-
// review restructure). Gated inline: signed out renders the shared SignInCard
// (the URL never changes). Shares /me's scoped styles (.me-area, styles/me.css).
export default function Profile() {
  return (
    <div className="container me-area">
      <ProfilePage />
    </div>
  );
}
