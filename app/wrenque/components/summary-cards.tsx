"use client";

import {
  UsersIcon,
  HourglassIcon,
  CourtIcon,
  PaddleIcon,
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

  const cards = [
    { label: "Checked in", value: checkedIn, icon: UsersIcon },
    { label: "Playing", value: playing, icon: PaddleIcon },
    { label: "Waiting", value: waiting, icon: HourglassIcon },
    { label: "Courts", value: courtsActive, icon: CourtIcon },
  ];

  return (
    <section aria-label="Session summary" className="wq-summary">
      <dl className="wq-summary-grid">
        {cards.map(({ label, value, icon: Icon }) => (
          <div className="wq-summary-card" key={label}>
            <dt><Icon /><span>{label}</span></dt>
            <dd className="wq-summary-number">
              {value}
              {label === "Courts" && <span className="sr-only"> active of {session.courtCount}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
