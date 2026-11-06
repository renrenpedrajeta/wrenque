"use client";

import { useEffect, useRef, useState } from "react";

import { ChevronDownIcon } from "@/app/wrenque/components/icons";
import { SkillBadge } from "@/app/wrenque/components/skill-select";
import type { PlayerOption } from "@/app/wrenque/lib/waiting";
import { formatWaitingTime } from "@/app/wrenque/lib/waiting";

/* Shared grid template so the header labels and every option row line up. The
   Skill column fits the widest badge ("Advanced Intermediate"). */
const ROW_COLUMNS = "grid grid-cols-[minmax(0,1fr)_9.5rem_3.5rem_2.75rem] items-center gap-x-2";

/* Player slot picker shared by the Add Game and Live-Courts Start Game
   dropdowns. A native <select> cannot render the extra columns, so this is a
   small listbox that shows each player's skill, current waiting time and games
   played. Player order is supplied by the caller (the Waiting Queue source of
   truth), and the waiting time is recomputed by the caller's clock each second
   so an open dropdown stays live. */
export default function PlayerSelect({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: string;
  options: PlayerOption[];
  onPick: (playerId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((player) => player.id === value) ?? null;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-wq-ink-mute">
        {label}
      </label>
      <button
        type="button"
        className="wq-select flex items-center justify-between gap-2 text-left"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((previous) => !previous)}
      >
        {selected ? (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{selected.name}</span>
            <SkillBadge level={selected.skillLevel} className="shrink-0" />
          </span>
        ) : (
          <span className="text-wq-ink-mute">Select player…</span>
        )}
        <ChevronDownIcon
          className={`h-4 w-4 shrink-0 text-wq-ink-mute transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div className="absolute left-0 right-0 z-20 mt-1 overflow-hidden rounded-lg border border-wq-border-strong bg-wq-surface shadow-[0_16px_40px_rgb(21_27_54/0.18)]">
          <div
            aria-hidden="true"
            className={`${ROW_COLUMNS} border-b border-wq-border px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-wide text-wq-ink-mute`}
          >
            <span>Player</span>
            <span className="text-right">Skill</span>
            <span className="text-right">Waiting</span>
            <span className="text-right">Games</span>
          </div>
          <ul role="listbox" aria-label={label} className="max-h-64 overflow-y-auto py-1">
            {options.map((player) => {
              const isSelected = player.id === value;
              return (
                <li key={player.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`${ROW_COLUMNS} w-full px-3 py-2 text-left text-sm transition-colors hover:bg-[#f4f5f9] ${
                      isSelected ? "bg-[#f8f6ff]" : ""
                    }`}
                    onClick={() => {
                      onPick(player.id);
                      setOpen(false);
                    }}
                  >
                    <span className="truncate font-medium text-wq-ink">
                      {player.name}
                    </span>
                    <SkillBadge level={player.skillLevel} className="justify-self-end" />
                    <span className="text-right text-xs tabular-nums text-wq-ink-mute">
                      {formatWaitingTime(player.waitingMs)}
                    </span>
                    <span className="text-right text-xs tabular-nums text-wq-ink-mute">
                      {player.gamesPlayed}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
