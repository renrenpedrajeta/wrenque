import {
  PLAYER_PROFILE_CONSENT_VERSION,
  PLAYER_PROFILE_NAME_MAX_LENGTH,
  PLAYER_PROFILE_PHOTO_SLOTS,
  PLAYER_PROFILE_SKILLS,
} from "@/app/player/profile-constants";

export function normalizePlayerDisplayName(value: string) {
  const name = value.trim();
  return Array.from(name).length >= 1 && Array.from(name).length <= PLAYER_PROFILE_NAME_MAX_LENGTH ? name : null;
}

export function isPlayerProfileSkill(value: string) {
  return PLAYER_PROFILE_SKILLS.some((skill) => skill.id === value);
}

type CompletePlayerProfile = {
  display_name: string;
  skill_level: string;
  photo_display_consent_version: string;
  photo_display_consent_at: string;
  profile_completed_at: string;
  photos: Array<{ slot: number; signedUrl: string }>;
};

export function isPlayerProfileComplete(profile: {
  display_name: string | null;
  skill_level: string | null;
  photo_display_consent_version: string | null;
  photo_display_consent_at: string | null;
  profile_completed_at: string | null;
  photos: Array<{ slot: number; signedUrl: string | null }>;
} | null | undefined): profile is CompletePlayerProfile {
  if (!profile || !profile.profile_completed_at || !normalizePlayerDisplayName(profile.display_name ?? "") ||
    !profile.skill_level || !isPlayerProfileSkill(profile.skill_level) ||
    profile.photo_display_consent_version !== PLAYER_PROFILE_CONSENT_VERSION ||
    !profile.photo_display_consent_at || profile.photos.length !== PLAYER_PROFILE_PHOTO_SLOTS.length) {
    return false;
  }
  return PLAYER_PROFILE_PHOTO_SLOTS.every((slot, index) =>
    profile.photos[index]?.slot === slot && Boolean(profile.photos[index]?.signedUrl),
  );
}
