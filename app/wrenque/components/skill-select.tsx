"use client";

import { CheckCircleIcon } from "@/app/wrenque/components/icons";
import {
  SKILL_TIERS,
  skillTierConfig,
  skillToneClass,
} from "@/app/wrenque/lib/skill";
import type { SkillLevel } from "@/app/wrenque/lib/store";

/* Read-only colored badge for a player's skill tier. Admin-only; never used on
   the player-facing Share to Screen display. */
export function SkillBadge({
  level,
  className,
}: {
  level: SkillLevel;
  className?: string;
}) {
  return (
    <span className={`${skillToneClass(level)} ${className ?? ""}`}>
      {skillTierConfig(level).label}
    </span>
  );
}

/* Skill picker used by the Add/Edit player form. Exactly one tier is selected
   at a time; the selected chip carries a check and a clear outline. */
export function SkillSelect({
  value,
  onChange,
}: {
  value: SkillLevel;
  onChange: (level: SkillLevel) => void;
}) {
  const selectedTier = skillTierConfig(value).id;

  return (
    <div
      role="radiogroup"
      aria-label="Skill level"
      className="grid w-fit grid-cols-[max-content_max-content] gap-2"
    >
      {SKILL_TIERS.map((tier) => {
        const selected = tier.id === selectedTier;
        const position =
          tier.id === "beginner" || tier.id === "advanced"
            ? "col-span-2 justify-self-start"
            : tier.id === "high-novice" || tier.id === "advanced-intermediate"
              ? "col-start-2"
              : "col-start-1";
        return (
          <button
            key={tier.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`wq-skill wq-skill-${tier.id} wq-skill-btn relative w-[11.25rem] ${position}${
              selected ? " is-selected" : ""
            }`}
            onClick={() => onChange(tier.level)}
          >
            {selected ? (
              <CheckCircleIcon
                className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2"
                aria-hidden="true"
              />
            ) : null}
            {tier.label}
          </button>
        );
      })}
    </div>
  );
}
