"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  CourtIcon,
  DownloadIcon,
  FlagIcon,
  ListIcon,
  LockIcon,
  PowerIcon,
  SettingsIcon,
  TrophyIcon,
  UsersIcon,
  WrenMarkIcon,
} from "@/app/wrenque/components/icons";
import { logoutAction } from "@/app/auth/actions";

const NAV_ITEMS = [
  { id: "live-session", label: "Live sessions", href: "/wrenque", icon: CourtIcon },
  { id: "players", label: "Players", href: "/wrenque/players", icon: UsersIcon },
  { id: "rankings", label: "Rankings", href: "/wrenque/leaderboard", icon: TrophyIcon },
  { id: "match-history", label: "Match history", href: "/wrenque#match-history", icon: ListIcon },
  { id: "backup-migration", label: "Backup & migration", href: "/venue-data-migration", icon: DownloadIcon },
  { id: "account-security", label: "Account security", href: "/account/security", icon: LockIcon },
  { id: "settings", label: "Settings", href: "/wrenque/settings", icon: SettingsIcon },
];

function isActive(id: string, pathname: string): boolean {
  if (id === "live-session") return pathname === "/wrenque";
  if (id === "players") return pathname === "/wrenque/players";
  if (id === "rankings") return pathname.startsWith("/wrenque/leaderboard");
  if (id === "settings") return pathname.startsWith("/wrenque/settings");
  return false;
}

export default function Sidebar() {
  const pathname = usePathname() ?? "";
  return (
    <aside className="wq-sidebar hidden h-dvh w-56 shrink-0 px-4 py-6 md:flex lg:w-64">
      <div className="flex items-center gap-2.5 px-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[linear-gradient(135deg,#8a70ff,#5a3ad9)] text-white shadow-[0_6px_16px_rgb(108_76_241/0.35)]">
          <WrenMarkIcon className="h-5 w-5" />
        </span>
        <div className="leading-tight">
          <div className="text-lg font-bold tracking-tight text-white">
            Wren<span className="text-[#a99bff]">Que</span>
          </div>
          <div className="font-wq-mono text-[0.625rem] uppercase tracking-[0.14em] text-[#7f88a5]">
            Open play
          </div>
        </div>
      </div>

      <div className="wq-sidebar-line mx-2 mt-6" />

      <nav aria-label="WrenQue" className="mt-4 flex flex-col gap-1 px-1">
        {NAV_ITEMS.map((item, index) => {
          const Icon = item.icon;
          const active = isActive(item.id, pathname);
          return (
            <div key={item.id}>
              {index === 4 ? <div className="wq-sidebar-line mx-2 mb-2 mt-3" /> : null}
              <Link
                href={item.href}
                className="wq-nav-item"
                {...(active ? { "data-active": true } : {})}
                aria-current={active ? "page" : undefined}
              >
                <Icon className="h-[1.125rem] w-[1.125rem] shrink-0" />
                <span className="truncate">{item.label}</span>
                {active ? <FlagIcon className="ml-auto h-3.5 w-3.5 shrink-0 opacity-80" /> : null}
              </Link>
            </div>
          );
        })}
        <form action={logoutAction} className="mt-1">
          <button className="wq-nav-item wq-nav-signout" type="submit">
            <PowerIcon className="h-[1.125rem] w-[1.125rem] shrink-0" />
            <span>Sign out</span>
          </button>
        </form>
      </nav>

      <div className="mt-auto px-2">
        <div className="wq-sidebar-line" />
        <div className="mt-4 flex items-center gap-1.5 px-1">
          <WrenMarkIcon className="h-3 w-3 text-[#7f88a5]" />
          <span className="font-wq-mono text-[0.625rem] uppercase tracking-[0.14em] text-[#7f88a5]">
            Powered by WrenLabs
          </span>
        </div>
      </div>
    </aside>
  );
}
