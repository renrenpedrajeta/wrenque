"use client";

import { useMemo, useState } from "react";

import Modal from "@/app/wrenque/components/modal";
import PlayerForm from "@/app/wrenque/components/player-form";
import { SkillBadge } from "@/app/wrenque/components/skill-select";
import { CheckCircleIcon, SearchIcon } from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { canJoinOpenPlayQueue, duplicateNameError, type SkillLevel } from "@/app/wrenque/lib/store";

export default function AddPlayerModal({ onClose }: { onClose: () => void }) {
  const {
    state,
    getActiveSession,
    addPlayer,
    checkInPlayer,
    isInSession,
    isPlayerNameTaken,
  } = useWrenQue();
  const active = getActiveSession(state);
  const [query, setQuery] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [addedName, setAddedName] = useState<string | null>(null);

  const lowerQuery = query.trim().toLowerCase();
  const savedPlayers = useMemo(() => {
    const filter = lowerQuery
      ? state.players.filter((player) =>
          player.name.toLowerCase().includes(lowerQuery),
        )
      : state.players;
    return [...filter].sort((a, b) => a.name.localeCompare(b.name));
  }, [state.players, lowerQuery]);

  function handleCreate(name: string, skillLevel: SkillLevel) {
    const player = addPlayer(name, skillLevel);
    if (!player) return;
    if (active) checkInPlayer(player.id);
    setAddedName(player.name);
    setFormKey((key) => key + 1);
    setQuery("");
  }

  const canCheckIn = active !== undefined;

  return (
    <Modal title="Add player" onClose={onClose}>
      <div className="space-y-5">
        <div>
          <h3 className="text-sm font-semibold text-wq-ink">New player</h3>
          <div className="mt-2">
            <PlayerForm
              key={formKey}
              submitLabel="Add player"
              onCancel={onClose}
              onSubmit={handleCreate}
              validateName={(name) =>
                isPlayerNameTaken(state, name)
                  ? duplicateNameError(name)
                  : null
              }
            />
          </div>
          {active ? (
            <p className="mt-2 text-xs text-wq-ink-mute">
              New players are checked into the session and placed at the back of
              the queue automatically.
            </p>
          ) : (
            <p className="mt-2 text-xs text-wq-ink-mute">
              There is no active session right now — the player will be saved so
              they can be checked in later.
            </p>
          )}
          {addedName ? (
            <p className="mt-2 rounded-lg bg-[#e3f1e8] px-3 py-2 text-sm font-medium text-[#32754e]">
              {addedName} added{active ? " and checked in" : ""}.
            </p>
          ) : null}
        </div>

        <div className="border-t border-wq-border pt-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-wq-ink">Saved players</h3>
            <span className="text-sm text-wq-ink-mute">
              {state.players.length} {state.players.length === 1 ? "player" : "players"}
            </span>
          </div>

          {state.players.length > 0 ? (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-wq-border bg-[#fafbfe] px-3 py-2">
              <SearchIcon className="h-4 w-4 text-wq-ink-mute" />
              <input
                type="search"
                aria-label="Search saved players"
                placeholder="Search players..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="w-full bg-transparent text-sm text-wq-ink outline-none placeholder:text-wq-ink-mute"
              />
            </div>
          ) : null}

          <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
            {savedPlayers.map((player) => {
              const checkedIn = isInSession(state, player.id) && !canJoinOpenPlayQueue(active, player.id);
              return (
                <li
                  key={player.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-wq-border bg-[#fafbfe] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-wq-ink">
                      {player.name}
                    </div>
                    <div className="mt-1">
                      <SkillBadge level={player.skillLevel} />
                    </div>
                  </div>
                  {checkedIn ? (
                    <span className="wq-badge wq-badge-idle shrink-0">
                      <CheckCircleIcon className="h-3.5 w-3.5" />
                      Checked in
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="wq-btn wq-btn-soft shrink-0 text-sm"
                      disabled={!canCheckIn}
                      title={canCheckIn ? undefined : "Start a session first"}
                      onClick={() => checkInPlayer(player.id)}
                    >
                      Check in
                    </button>
                  )}
                </li>
              );
            })}
            {state.players.length > 0 && savedPlayers.length === 0 ? (
              <li className="rounded-lg border border-dashed border-wq-border px-3 py-3 text-center text-sm text-wq-ink-mute">
                No saved players match &ldquo;{query}&rdquo;.
              </li>
            ) : null}
          </ul>

          {state.players.length === 0 ? (
            <p className="mt-3 text-sm text-wq-ink-mute">
              No saved players yet. Add someone above and they will be ready to
              check in next time.
            </p>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}