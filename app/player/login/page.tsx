import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import { redirect } from "next/navigation";
import Link from "next/link";
import { BackendAuthorizationError } from "@/app/wrenque/server/supabase";
import { cookies } from "next/headers";
import { PlayerLoginForm } from "@/app/player/player-login-form";
import { getActivePlayer } from "@/app/player/player-access";
import { verifyPlayerChallenge } from "@/app/player/auth-core";
import type { PlayerAuthState } from "@/app/player/actions";
import { PLAYER_CHALLENGE_COOKIE_NAME } from "@/app/player/player-auth-constants";
import { getPlayerProfile } from "@/app/player/profile-data";
import { isPlayerProfileComplete } from "@/app/player/profile-validation";

export default async function PlayerLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  let player;
  try {
    player = await getActivePlayer();
  } catch (error) {
    if (!(error instanceof BackendAuthorizationError) || error.status !== 503) throw error;
    return (
      <main className="wq-auth">
        <section className="wq-auth-card" aria-labelledby="player-login-title">
          <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /> · PLAYER</p>
          <h1 id="player-login-title">Player Login</h1>
          <p>Player sign-in is unavailable on this server.</p>
          <Link className="wq-player-back" href="/">Back to Wrenque</Link>
        </section>
      </main>
    );
  }
  if (player) {
    let destination = "/player/profile/setup";
    try {
      destination = isPlayerProfileComplete(await getPlayerProfile(player.id))
        ? "/player/profile"
        : "/player/profile/setup";
    } catch {
      destination = "/player/profile/unavailable";
    }
    redirect(destination);
  }
  const jar = await cookies();
  let initialState: PlayerAuthState = { stage: "email" };
  if (params.error === "session") {
    initialState.error = "Your player session has ended. Sign in again to continue.";
  }
  if (params.change !== "1") {
    try {
      const challenge = verifyPlayerChallenge(jar.get(PLAYER_CHALLENGE_COOKIE_NAME)?.value);
      if (challenge) initialState = {
        stage: "verify",
        email: challenge.email,
        notice: "Enter the six-digit code sent to your email address.",
      };
    } catch {
      // Missing local signing configuration leaves the email form available;
      // server actions fail closed and explain that sign-in is unavailable.
    }
  }
  return (
    <main className="wq-auth">
      <section className="wq-auth-card" aria-labelledby="player-login-title">
        <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /> · PLAYER</p>
        <h1 id="player-login-title">Player Login</h1>
        <p>Enter your email to continue.</p>
        <PlayerLoginForm initialState={initialState} />
      </section>
    </main>
  );
}
