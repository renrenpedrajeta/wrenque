import "server-only";

import { createSupabaseServiceClient } from "@/app/wrenque/server/admin-clients";
import {
  PLAYER_PHOTO_BUCKET,
  PLAYER_PHOTO_SIGNED_URL_SECONDS,
  PLAYER_PROFILE_PHOTO_SLOTS,
} from "@/app/player/profile-constants";

export type PlayerProfileRecord = {
  user_id: string;
  display_name: string | null;
  skill_level: string | null;
  photo_display_consent_version: string | null;
  photo_display_consent_at: string | null;
  profile_completed_at: string | null;
};

export type PlayerProfileView = PlayerProfileRecord & {
  photos: Array<{ slot: number; objectKey: string | null; signedUrl: string | null }>;
};

export async function getPlayerProfile(userId: string): Promise<PlayerProfileView | null> {
  const service = createSupabaseServiceClient();
  const [{ data: profile, error: profileError }, { data: photoRows, error: photoError }] = await Promise.all([
    service.from("player_profiles")
      .select("user_id,display_name,skill_level,photo_display_consent_version,photo_display_consent_at,profile_completed_at")
      .eq("user_id", userId)
      .maybeSingle(),
    service.from("player_profile_photos")
      .select("slot,object_key")
      .eq("user_id", userId),
  ]);
  if (profileError || photoError) throw new Error("Player profile could not be loaded.");
  const photosBySlot = new Map<number, string>();
  for (const photo of photoRows ?? []) photosBySlot.set(Number(photo.slot), String(photo.object_key));
  const photos = await Promise.all(PLAYER_PROFILE_PHOTO_SLOTS.map(async (slot) => {
    const objectKey = photosBySlot.get(slot) ?? null;
    if (!objectKey) return { slot, objectKey: null, signedUrl: null };
    const { data, error } = await service.storage.from(PLAYER_PHOTO_BUCKET)
      .createSignedUrl(objectKey, PLAYER_PHOTO_SIGNED_URL_SECONDS);
    if (error || !data?.signedUrl) throw new Error("A saved player profile photo could not be accessed.");
    return { slot, objectKey, signedUrl: data.signedUrl };
  }));
  if (!profile) {
    return {
      user_id: userId,
      display_name: null,
      skill_level: null,
      photo_display_consent_version: null,
      photo_display_consent_at: null,
      profile_completed_at: null,
      photos,
    };
  }
  return { ...profile, photos } as PlayerProfileView;
}
