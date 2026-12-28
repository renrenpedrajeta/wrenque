import type { Metadata } from "next";
import Link from "next/link";
import AppShell from "@/app/wrenque/components/app-shell";
import MatchHistory from "@/app/wrenque/components/match-history";

export const metadata: Metadata = { title: "Match History — WrenQue" };

export default function MatchHistoryPage() {
  return (
    <AppShell className="wq-dashboard">
      <main>
        <Link href="/wrenque" className="wq-btn wq-btn-link mb-3 md:hidden">← Dashboard</Link>
        <MatchHistory />
      </main>
    </AppShell>
  );
}
