import { SKILL_TIERS, type SkillTier } from "@/app/wrenque/lib/skill";

export const PLAYER_PROFILE_NAME_MAX_LENGTH = 80;
export const PLAYER_PROFILE_CONSENT_VERSION = "player-photo-display-v1";
export const PLAYER_PROFILE_PHOTO_SLOTS = [1, 2, 3, 4] as const;
export const PLAYER_AVATAR_FRAME_DURATIONS_MS = [3750, 750, 750, 750] as const;
export const PLAYER_PROFILE_SKILLS = SKILL_TIERS.map(({ id, label }) => ({ id, label })) as readonly { id: SkillTier; label: string }[];
export const PLAYER_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PLAYER_PHOTO_SIGNED_URL_SECONDS = 60 * 60;
export const PLAYER_PHOTO_BUCKET = "player-avatars";
