"use client";

import { useId, useState } from "react";

import { LockIcon, UnlockIcon } from "@/app/wrenque/components/icons";
import RemoveIconButton from "@/app/wrenque/components/remove-icon-button";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { filterPartnerPickerPlayers } from "@/app/wrenque/lib/lock-in-partner-picker";

type PartnerPlayer = { id: string; name: string };

function PartnerPicker({
  players,
  value,
  excludeId,
  excludeIds,
  disabled = false,
  onPick,
}: {
  players: PartnerPlayer[];
  value: string;
  excludeId?: string;
  excludeIds?: ReadonlySet<string>;
  disabled?: boolean;
  onPick: (id: string) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const selected = players.find((player) => player.id === value);
  const choices = filterPartnerPickerPlayers(players, value, excludeId, query, excludeIds);
  const isOpen = open && !disabled;

  return (
    <div className="relative min-w-0">
      <input
        aria-label="Search registered players"
        role="combobox"
        aria-controls={listId}
        aria-expanded={isOpen}
        value={isOpen ? query : selected?.name ?? ""}
        disabled={disabled}
        placeholder="Search player…"
        onFocus={() => {
          if (disabled) return;
          setOpen(true);
          setQuery("");
        }}
        onChange={(event) => {
          if (disabled) return;
          setQuery(event.target.value);
          setOpen(true);
        }}
        className="w-full min-w-0 rounded-lg border border-wq-border bg-white px-2 py-2 text-xs disabled:cursor-not-allowed disabled:bg-wq-surface-soft disabled:text-wq-ink-soft disabled:opacity-100"
      />
      {isOpen ? (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 max-h-48 overflow-auto rounded-lg border border-wq-border bg-white shadow-lg"
        >
          {choices.map((player) => (
            <button
              key={player.id}
              type="button"
              role="option"
              aria-selected={player.id === value}
              className="block w-full truncate px-2 py-2 text-left text-xs hover:bg-[#f4f5f9]"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onPick(player.id);
                setOpen(false);
                setQuery("");
              }}
            >
              {player.name}
            </button>
          ))}
          <button
            type="button"
            className="w-full border-t p-1 text-xs"
            onClick={() => setOpen(false)}
          >
            Close
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function LockInPartners() {
  const {
    state,
    getActiveSession,
    createLockInPartner,
    editLockInPartner,
    setLockInPartnerLocked,
    removeLockInPartner,
  } = useWrenQue();
  const session = getActiveSession(state);
  const [draft, setDraft] = useState<[string, string]>(["", ""]);
  const [error, setError] = useState("");

  if (!session) return null;

  const pairs = session.lockInPartners ?? [];
  const players = state.players.map(({ id, name }) => ({ id, name }));
  const assignedPlayerIds = new Set(pairs.flatMap((pair) => [pair.player1Id, pair.player2Id]));

  function changeDraft(slot: 0 | 1, id: string) {
    const next: [string, string] = [...draft];
    next[slot] = id;
    setDraft(next);
    if (next[0] && next[1]) {
      const result = createLockInPartner(next[0], next[1]);
      if (result.ok) {
        setDraft(["", ""]);
        setError("");
      } else {
        setError(result.error);
      }
    }
  }

  return (
    <section aria-labelledby="lock-in-partners-title" className="wq-card min-w-0 p-5">
      <h2 id="lock-in-partners-title" className="wq-title">Lock-in Partners</h2>
      <p className="mt-1 text-xs text-wq-ink-soft">
        Locked partners stay on the same team in new standard games.
      </p>

      <div className="mt-3 grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_2rem_2rem] items-center gap-1 text-[0.6rem] font-semibold uppercase text-wq-ink-mute">
        <span>#</span>
        <span>Player 1</span>
        <span>Player 2</span>
        <span className="sr-only">Lock</span>
        <span className="sr-only">Remove</span>
      </div>

      <div className="mt-1 space-y-2">
        {pairs.map((pair, index) => (
          <div
            key={pair.id}
            className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_2rem_2rem] items-center gap-1"
          >
            <span className="text-xs">{index + 1}</span>
            <PartnerPicker
              key={`${pair.id}-player1-${pair.locked}`}
              players={players}
              value={pair.player1Id}
              excludeId={pair.player2Id}
              excludeIds={assignedPlayerIds}
              disabled={pair.locked}
              onPick={(id) => {
                const result = editLockInPartner(pair.id, 1, id);
                setError(result.ok ? "" : result.error);
              }}
            />
            <PartnerPicker
              key={`${pair.id}-player2-${pair.locked}`}
              players={players}
              value={pair.player2Id}
              excludeId={pair.player1Id}
              excludeIds={assignedPlayerIds}
              disabled={pair.locked}
              onPick={(id) => {
                const result = editLockInPartner(pair.id, 2, id);
                setError(result.ok ? "" : result.error);
              }}
            />
            <button
              type="button"
              aria-label={pair.locked ? "Unlock Partners" : "Lock Partners"}
              aria-pressed={pair.locked}
              title={pair.locked ? "Unlock Partners" : "Lock Partners"}
              className="wq-btn wq-btn-ghost h-8 w-8 p-0 text-wq-ink-mute"
              onClick={() => setLockInPartnerLocked(pair.id, !pair.locked)}
            >
              {pair.locked ? <LockIcon className="h-5 w-5" /> : <UnlockIcon className="h-5 w-5" />}
            </button>
            <RemoveIconButton
              label={`Remove partnership ${index + 1}`}
              title="Remove partnership"
              onClick={() => removeLockInPartner(pair.id)}
            />
          </div>
        ))}

        <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_2rem_2rem] items-center gap-1">
          <span className="text-xs">{pairs.length + 1}</span>
          <PartnerPicker
            players={players}
            value={draft[0]}
            excludeId={draft[1] || undefined}
            excludeIds={assignedPlayerIds}
            onPick={(id) => changeDraft(0, id)}
          />
          <PartnerPicker
            players={players}
            value={draft[1]}
            excludeId={draft[0] || undefined}
            excludeIds={assignedPlayerIds}
            onPick={(id) => changeDraft(1, id)}
          />
          <span className="text-center text-[0.6rem] text-wq-ink-mute">New</span>
          <span />
        </div>
      </div>

      {error ? <p role="alert" className="mt-2 text-xs text-red-700">{error}</p> : null}
    </section>
  );
}
