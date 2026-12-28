"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { ChevronDownIcon, ChevronUpIcon, SearchIcon, UserPlusIcon } from "@/app/wrenque/components/icons";
import RemoveIconButton from "@/app/wrenque/components/remove-icon-button";
import { useNow } from "@/app/wrenque/hooks/use-now";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { SkillBadge } from "@/app/wrenque/components/skill-select";
import { getGamesPlayedForPlayer } from "@/app/wrenque/lib/stats";
import { formatWaitingTime, waitingMsFor } from "@/app/wrenque/lib/waiting";

export default function WaitingQueue({ onAddPlayer }: { onAddPlayer: () => void }) {
  const { state, getActiveSession, getWaitingPlayerIds, getPlayer, moveInQueue, removeFromQueue, isKingQueenPlayerPending } = useWrenQue();
  const [query, setQuery] = useState("");
  const session = getActiveSession(state);
  const waitingIds = useMemo(() => session ? getWaitingPlayerIds(session) : [], [session, getWaitingPlayerIds]);
  const rows = useMemo(() => waitingIds
    .map((playerId, index) => ({ index, player: getPlayer(state, playerId) }))
    .filter((entry) => entry.player !== undefined)
    .map((entry) => ({ ...entry, player: entry.player!, gamesPlayed: getGamesPlayedForPlayer(state, session!.id, entry.player!.id), isPending: isKingQueenPlayerPending(session, entry.player!.id) })),
  [waitingIds, state, getPlayer, session, isKingQueenPlayerPending]);
  const now = useNow(rows.length > 0);
  const lowerQuery = query.trim().toLowerCase();
  const visibleRows = lowerQuery ? rows.filter((row) => row.player.name.toLowerCase().includes(lowerQuery)) : rows;

  return (
    <section aria-labelledby="waiting-queue-title">
      <h2 id="waiting-queue-title" className="wq-title board-heading">Waiting queue</h2>
      <div className="board-panel">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 bg-wq-purple-soft px-4 py-3">
          <p className="mt-0.5 text-sm text-wq-ink-soft">The next game pulls from the front of this list.</p>
          <div className="flex flex-wrap items-center gap-2">
            {rows.length > 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-wq-border bg-[#fafbfe] px-3 py-2">
                <SearchIcon className="h-4 w-4 text-wq-ink-mute" />
                <input type="search" aria-label="Search the queue" placeholder="Search queue..." value={query} onChange={(event) => setQuery(event.target.value)} className="w-36 bg-transparent text-sm text-wq-ink outline-none placeholder:text-wq-ink-mute sm:w-44" />
              </div>
            ) : null}
            <button type="button" className="wq-btn wq-btn-soft" onClick={onAddPlayer}><UserPlusIcon className="h-4 w-4" />Check in player</button>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 border-t border-wq-border py-10 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#eceef5] text-wq-ink-mute"><SearchIcon className="h-5 w-5" /></span>
            <h3 className="mt-1 text-base font-bold text-wq-ink">{session && session.playerIds.length > 0 ? "No players waiting" : "No players checked in yet"}</h3>
            <p className="max-w-[22rem] text-sm leading-relaxed text-wq-ink-soft">{session && session.playerIds.length > 0 ? "Everyone checked in is on a court or booked into an upcoming game. Finish a game to free players for the queue." : "Add players to start building the queue. The first four ready players will form the opening game."}</p>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[42rem] border-collapse">
              <thead><tr>
                <th scope="col" className="wq-th w-12">#</th><th scope="col" className="wq-th">Player</th><th scope="col" className="wq-th whitespace-nowrap">Skill</th><th scope="col" className="wq-th text-right">Waiting time</th><th scope="col" className="wq-th text-right">Games played</th><th scope="col" className="wq-th text-right"><span className="sr-only">Queue actions</span></th>
              </tr></thead>
              <tbody>{visibleRows.map((row) => (
                <tr key={row.player.id} className="wq-row">
                  <td className="wq-td tabular-nums text-wq-ink-mute">{row.index + 1}</td>
                  <td className="wq-td max-w-[14rem] truncate font-medium text-wq-ink">{row.player.name}</td>
                  <td className="wq-td whitespace-nowrap"><SkillBadge level={row.player.skillLevel} /></td>
                  <td className="wq-td text-right tabular-nums text-wq-ink-soft">{formatWaitingTime(waitingMsFor(session, row.player.id, now))}</td>
                  <td className="wq-td text-right tabular-nums text-wq-ink-mute">{row.gamesPlayed}</td>
                  <td className="wq-td"><div className="flex items-center justify-end gap-1">
                    <button type="button" className="wq-btn wq-btn-ghost h-8 w-8 p-0" aria-label={`Move ${row.player.name} up`} disabled={row.index === 0 || row.isPending || isKingQueenPlayerPending(session, waitingIds[row.index - 1] ?? "")} onClick={() => moveInQueue(row.player.id, "up")}><ChevronUpIcon className="h-4 w-4" /></button>
                    <button type="button" className="wq-btn wq-btn-ghost h-8 w-8 p-0" aria-label={`Move ${row.player.name} down`} disabled={row.index === rows.length - 1 || row.isPending || isKingQueenPlayerPending(session, waitingIds[row.index + 1] ?? "")} onClick={() => moveInQueue(row.player.id, "down")}><ChevronDownIcon className="h-4 w-4" /></button>
                    <RemoveIconButton label={`Remove ${row.player.name} from queue`} title="Remove from queue" disabled={row.isPending} onClick={() => removeFromQueue(row.player.id)} />
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
            {visibleRows.length === 0 ? <p className="mt-3 rounded-lg border border-dashed border-wq-border px-3 py-3 text-center text-sm text-wq-ink-mute">No players match &ldquo;{query}&rdquo;.</p> : null}
          </div>
        )}
        <div className="flex items-center justify-between border-t border-wq-border px-4 py-3">
          <span className="text-sm text-wq-ink-soft">{rows.length} {rows.length === 1 ? "player" : "players"} waiting</span>
          <Link href="/wrenque/players" className="wq-btn wq-btn-link text-sm font-semibold">View all</Link>
        </div>
      </div>
    </section>
  );
}
