import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import { redirect } from "next/navigation";
import { getActivePlayer } from "@/app/player/player-access";
import { getPlayerProfile } from "@/app/player/profile-data";
import { PlayerProfileSetupForm } from "@/app/player/profile-setup-form";
import { playerSignOutAction } from "@/app/player/actions";

export default async function PlayerProfileSetupPage() {
  const player = await getActivePlayer();
  if (!player) redirect("/player/login?error=session");
  let profile;
  try {
    profile = await getPlayerProfile(player.id);
  } catch {
    redirect("/player/profile/unavailable");
  }
  const complete = Boolean(profile?.profile_completed_at);

  return (
    <main className="wq-auth wq-player-profile-page">
      <section className="wq-auth-card wq-player-profile-card" aria-labelledby="player-profile-setup-heading">
        <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /> · PLAYER</p>
        <h1 id="player-profile-setup-heading">{complete ? "Edit your profile" : "Complete your profile"}</h1>
        <PlayerProfileSetupForm profile={{
          displayName: profile?.display_name ?? null,
          skillLevel: profile?.skill_level ?? null,
          consented: Boolean(profile?.photo_display_consent_version),
          photos: profile?.photos ?? [1, 2, 3, 4].map((slot) => ({ slot, signedUrl: null })),
        }} />
        <form action={playerSignOutAction} className="wq-player-signout-form">
          <button className="wq-auth-link-button" type="submit">Sign out</button>
        </form>
      </section>
    </main>
  );
}
