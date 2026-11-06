"use client";

import {
  CheckCircleIcon,
  ClockIcon,
  CourtIcon,
  PlayCircleIcon,
} from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";

export default function SummaryCards() {
  const {
    state,
    getActiveSession,
    getPlayingPlayerIds,
    getLiveMatches,
    getWaitingPlayerIds,
  } = useWrenQue();
  const session = getActiveSession(state);
  if (!session) return null;

  const checkedIn = session.playerIds.length;
  /* Waiting excludes anyone on a court or reserved in a queued game. */
  const waiting = getWaitingPlayerIds(session).length;
  const playing = getPlayingPlayerIds(session).length;
  const courtsActive = getLiveMatches(session).length;

  const CARDS = [
    {
      id: "checked-in",
      label: "Checked in",
      value: String(checkedIn),
      note: null,
      suffix: null,
      icon: CheckCircleIcon,
      tint: "bg-[#eceef5] text-wq-ink-soft",
    },
    {
      id: "playing",
      label: "Playing",
      value: String(playing),
      note: null,
      suffix: null,
      icon: PlayCircleIcon,
      tint: "bg-wq-purple-soft text-wq-purple-deep",
    },
    {
      id: "waiting",
      label: "Waiting",
      value: String(waiting),
      note: null,
      suffix: null,
      icon: ClockIcon,
      tint: "bg-[#e3f1e8] text-wq-green-deep",
    },
    {
      id: "courts",
      label: "Courts",
      value: String(courtsActive),
      note: `/ ${session.courtCount}`,
      suffix: "active",
      icon: CourtIcon,
      tint: "bg-[#fbf0d9] text-wq-mustard-deep",
    },
  ];

  return (
    <section aria-label="Session summary" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {CARDS.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.id} className="wq-card flex items-center gap-3.5 p-4">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.tint}`}
            >
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold tracking-tight text-wq-ink">
                  {card.value}
                </span>
                {card.note ? (
                  <span className="text-sm font-semibold text-wq-ink-mute">{card.note}</span>
                ) : null}
              </div>
              <div className="truncate text-sm text-wq-ink-soft">
                {card.label}
                {card.suffix ? (
                  <span className="text-wq-ink-mute"> {card.suffix}</span>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}