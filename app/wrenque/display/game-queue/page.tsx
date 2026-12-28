import type { Metadata } from "next";

import GameQueueDisplay from "@/app/wrenque/display/game-queue/game-queue-display";

export const metadata: Metadata = {
  title: "WrenQue — Game Queue Display",
  icons: { icon: "/landing/court-mark.webp" },
  description:
    "A player-facing display of the upcoming WrenQue game queue for a TV or external monitor.",
};

export default async function GameQueueDisplayPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string }>;
}) {
  const preview =
    process.env.NODE_ENV === "development" &&
    (await searchParams).preview === "shutter";
  return <GameQueueDisplay preview={preview} />;
}
