"use client";

import { useEffect, useRef, useState } from "react";

import {
  CheckCircleIcon,
  ChevronDownIcon,
} from "@/app/wrenque/components/icons";
import {
  getLeaderboardTheme,
  LEADERBOARD_THEMES,
  type LeaderboardTheme,
  type LeaderboardThemeId,
} from "@/app/wrenque/lib/leaderboard-themes";

function Swatch({ theme }: { theme: LeaderboardTheme }) {
  return (
    <span
      className="wq-lb-swatch"
      style={{ backgroundColor: theme.swatch[0] }}
      aria-hidden="true"
    >
      <span style={{ backgroundColor: theme.swatch[1] }} />
      <span style={{ backgroundColor: theme.swatch[2] }} />
    </span>
  );
}

/* Compact "Choose a theme" control: a trigger that opens a listbox of the five
   approved themes, each with a colour thumbnail and a selected state. */
export default function ThemePicker({
  value,
  onChange,
}: {
  value: LeaderboardThemeId;
  onChange: (id: LeaderboardThemeId) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = getLeaderboardTheme(value);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className="wq-theme-picker" ref={rootRef}>
      <button
        type="button"
        className="wq-theme-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((previous) => !previous)}
      >
        <Swatch theme={current} />
        <span className="wq-theme-trigger__label">Choose a theme</span>
        <span className="wq-theme-trigger__value">{current.name}</span>
        <ChevronDownIcon className="wq-theme-trigger__chevron h-4 w-4" />
      </button>

      {open ? (
        <div className="wq-theme-menu" role="listbox" aria-label="Rankings themes">
          {LEADERBOARD_THEMES.map((theme) => {
            const selected = theme.id === value;
            return (
              <button
                key={theme.id}
                type="button"
                role="option"
                aria-selected={selected}
                className="wq-theme-option"
                data-selected={selected}
                onClick={() => {
                  onChange(theme.id);
                  setOpen(false);
                }}
              >
                <Swatch theme={theme} />
                <span className="wq-theme-option__text">
                  <span className="wq-theme-option__name">{theme.name}</span>
                  <span className="wq-theme-option__blurb">{theme.blurb}</span>
                </span>
                {selected ? (
                  <CheckCircleIcon className="wq-theme-option__check h-4 w-4" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
