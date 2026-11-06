import type { Metadata } from "next";

import GameQueueDisplay from "@/app/wrenque/display/game-queue/game-queue-display";

export const metadata: Metadata = {
  title: "WrenQue — Game Queue Display",
  description:
    "A player-facing display of the upcoming WrenQue game queue for a TV or external monitor.",
};

export default function GameQueueDisplayPage() {
  return <GameQueueDisplay />;
}
