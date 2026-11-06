import type { LegacySkillLevel, SkillLevel } from "@/app/wrenque/lib/store";

export type SkillTier =
  | "beginner"
  | "novice"
  | "high-novice"
  | "lower-intermediate"
  | "advanced-intermediate"
  | "advanced";

export type SkillTierConfig = {
  id: SkillTier;
  label: string;
  color: string;
  /* Canonical value saved for a new or edited player. */
  level: SkillTier;
};

export const SKILL_TIERS: readonly SkillTierConfig[] = [
  { id: "beginner", label: "Beginner", color: "#F2E3A0", level: "beginner" },
  { id: "novice", label: "Novice", color: "#B8D8B8", level: "novice" },
  { id: "high-novice", label: "High Novice", color: "#AFCBE8", level: "high-novice" },
  { id: "lower-intermediate", label: "Lower Intermediate", color: "#B99A82", level: "lower-intermediate" },
  { id: "advanced-intermediate", label: "Advanced Intermediate", color: "#34383F", level: "advanced-intermediate" },
  { id: "advanced", label: "Advanced", color: "#E8A0A0", level: "advanced" },
];

/* Legacy numeric values remain in localStorage and retain their historical
   meaning: 1 Beginner, 2 Novice, 3 Intermediate, and 4–5 Advanced. */
export function skillTierFor(level: SkillLevel): SkillTier {
  if (typeof level === "string") {
    return SKILL_TIERS.some((tier) => tier.id === level)
      ? (level as SkillTier)
      : "beginner";
  }
  if (level === 1) return "beginner";
  if (level === 2) return "novice";
  if (level === 3) return "lower-intermediate";
  return "advanced";
}

export function skillTierConfig(level: SkillLevel): SkillTierConfig {
  return SKILL_TIERS.find((tier) => tier.id === skillTierFor(level)) ?? SKILL_TIERS[0]!;
}

export function skillLabel(level: SkillLevel): string {
  return skillTierConfig(level).label;
}

export function skillToneClass(level: SkillLevel): string {
  return `wq-skill wq-skill-${skillTierFor(level)}`;
}

/* Historical estimates stay exactly as before; new levels use an ordered
   strength scale consumed by Auto Fill's existing balancing score. */
export function baseStrengthForSkill(level: SkillLevel): number {
  if (typeof level === "number") {
    const legacy: Record<LegacySkillLevel, number> = {
      1: 1.2,
      2: 2.1,
      3: 3,
      4: 4.5,
      5: 4.5,
    };
    return legacy[level];
  }
  const strength: Record<SkillTier, number> = {
    beginner: 1.2,
    novice: 2.1,
    "high-novice": 2.6,
    "lower-intermediate": 3.1,
    "advanced-intermediate": 3.8,
    advanced: 4.5,
  };
  return strength[skillTierFor(level)];
}

/* Numeric skill values for existing leaderboard tie-break behavior. */
export function skillOrderValue(level: SkillLevel): number {
  if (typeof level === "number") return level;
  return SKILL_TIERS.findIndex((tier) => tier.id === level) + 1;
}
