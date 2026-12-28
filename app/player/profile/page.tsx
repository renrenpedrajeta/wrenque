import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getActivePlayer } from "@/app/player/player-access";
import { getPlayerProfile } from "@/app/player/profile-data";
import { playerSignOutAction } from "@/app/player/actions";
import { AnimatedAvatar } from "@/app/player/animated-avatar";
import { PLAYER_PROFILE_SKILLS } from "@/app/player/profile-constants";
import { isPlayerProfileComplete } from "@/app/player/profile-validation";

export default async function PlayerProfilePage() {
  const player = await getActivePlayer();
  if (!player) redirect("/player/login?error=session");
  let profile;
  try {
    profile = await getPlayerProfile(player.id);
  } catch {
    redirect("/player/profile/unavailable");
  }
  if (!isPlayerProfileComplete(profile)) redirect("/player/profile/setup");
  const skillLabel = PLAYER_PROFILE_SKILLS.find((skill) => skill.id === profile.skill_level)?.label ?? "";

  return (
    <main className="wq-auth wq-player-profile-page">
      <section className="wq-auth-card wq-player-dashboard-card" aria-labelledby="player-profile-heading">
        <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /> · PLAYER</p>
        <h1 id="player-profile-heading">My Profile</h1>
        <AnimatedAvatar photos={profile.photos.map((photo) => photo.signedUrl)} label={`${profile.display_name} avatar`} />
        <div className="wq-player-profile-summary">
          <h2>{profile.display_name}</h2>
          <p>{skillLabel}</p>
          <span>Profile complete</span>
        </div>
        <div className="wq-player-dashboard-actions">
          <Link href="/player/profile/setup">Edit Profile</Link>
          <form action={playerSignOutAction}><button type="submit">Sign out</button></form>
        </div>
        <details className="wq-player-consent-review">
          <summary>Photo display use</summary>
          <p>Your name, skill level, and uploaded photos may appear on venue screens during Wrenque match introductions. Your photos are stored privately.</p>
          <p>Disclosure version: {profile.photo_display_consent_version ?? "Not recorded"}</p>
          <p>Nothing here means you have joined a venue or active session.</p>
        </details>
        <div className="wq-player-private-photo-review" aria-label="Saved photo slots">
          {profile.photos.map((photo) => (
            <Image key={photo.slot} src={photo.signedUrl!} alt={`Saved profile photo ${photo.slot}`} width={80} height={100} unoptimized />
          ))}
        </div>
      </section>
    </main>
  );
}
