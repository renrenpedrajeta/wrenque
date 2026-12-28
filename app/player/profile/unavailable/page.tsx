import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import Link from "next/link";
import { redirect } from "next/navigation";
import { playerSignOutAction } from "@/app/player/actions";
import { getActivePlayer } from "@/app/player/player-access";

export default async function PlayerProfileUnavailablePage() {
  const player = await getActivePlayer();
  if (!player) redirect("/player/login?error=session");

  return (
    <main className="wq-auth">
      <section className="wq-auth-card" aria-labelledby="profile-unavailable-title">
        <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /> · PLAYER</p>
        <h1 id="profile-unavailable-title">Profile temporarily unavailable</h1>
        <p>We couldn’t check your saved profile right now. Your existing profile and photos have not been changed.</p>
        <div className="wq-player-auth-actions">
          <Link href="/player/welcome">Try again</Link>
          <form action={playerSignOutAction}>
            <button type="submit">Sign out</button>
          </form>
        </div>
      </section>
    </main>
  );
}
