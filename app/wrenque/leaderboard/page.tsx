import type { Metadata } from "next";

import LeaderboardView from "@/app/wrenque/leaderboard/leaderboard-view";

export const metadata: Metadata = {
  title: "WrenQue — Session Leaderboard",
  description:
    "A screenshot-friendly session leaderboard for WrenQue open play.",
};

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string }>;
}) {
  const params = await searchParams;
  return <LeaderboardView sessionId={params.session ?? null} />;
}