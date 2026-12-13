import { redirect } from "next/navigation";
import { getActivePlayer } from "@/app/player/player-access";
import { getPlayerProfile } from "@/app/player/profile-data";
import { isPlayerProfileComplete } from "@/app/player/profile-validation";

export default async function PlayerWelcomePage() {
  const player = await getActivePlayer();
  if (!player) redirect("/player/login?error=session");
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
