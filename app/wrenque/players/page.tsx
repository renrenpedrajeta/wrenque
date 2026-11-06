import type { Metadata } from "next";

import AppShell from "@/app/wrenque/components/app-shell";
import PlayersScreen from "@/app/wrenque/components/players-screen";

export const metadata: Metadata = {
  title: "Players — WrenQue",
  description:
    "Saved players for WrenQue open play sessions — add, edit, and check players in.",
};

export default function PlayersPage() {
  return (
    <AppShell>
      <PlayersScreen />
    </AppShell>
  );
}