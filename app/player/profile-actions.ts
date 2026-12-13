"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertSameOriginServerAction } from "@/app/wrenque/server/request-security";
import { createSupabaseServiceClient } from "@/app/wrenque/server/admin-clients";
import { getActivePlayer } from "@/app/player/player-access";
import { PlayerPhotoValidationError, processPlayerPhoto } from "@/app/player/profile-image";
import { isPlayerProfileSkill, normalizePlayerDisplayName } from "@/app/player/profile-validation";
import {
  PLAYER_PHOTO_BUCKET,
  PLAYER_PHOTO_SIGNED_URL_SECONDS,
  PLAYER_PROFILE_CONSENT_VERSION,
  PLAYER_PROFILE_NAME_MAX_LENGTH,
} from "@/app/player/profile-constants";

export type PlayerProfileActionState = { error?: string; notice?: string };
export type PlayerPhotoActionState = { error?: string; notice?: string; signedUrl?: string; updatedAt?: number };

export async function savePlayerProfileAction(
  _previous: PlayerProfileActionState,
  formData: FormData,
): Promise<PlayerProfileActionState> {
  await assertSameOriginServerAction();
  const player = await getActivePlayer();
  if (!player) redirect("/player/login?error=session");

  const displayName = normalizePlayerDisplayName(String(formData.get("displayName") ?? ""));
  const skillLevel = String(formData.get("skillLevel") ?? "");
  const hasConsent = formData.get("photoDisclosure") === "on";
  if (!displayName) {
    return { error: `Enter a name or nickname from 1 to ${PLAYER_PROFILE_NAME_MAX_LENGTH} characters.` };
  }
  if (!isPlayerProfileSkill(skillLevel)) {
    return { error: "Choose one of the six Wrenque skill levels." };
  }
  const service = createSupabaseServiceClient();
  const { data, error } = await service.rpc("save_player_profile", {
    p_user_id: player.id,
    p_display_name: displayName,
    p_skill_level: skillLevel,
    p_consent_version: hasConsent ? PLAYER_PROFILE_CONSENT_VERSION : null,
    p_consent: hasConsent,
  });
  const result = Array.isArray(data) ? data[0] : data;
  if (error || !result) return { error: "Your profile could not be saved. Please try again." };

  revalidatePath("/player/profile/setup");
  revalidatePath("/player/profile");
  if (result.profile_completed === true && Number(result.photo_count) === 4) redirect("/player/profile");
  const { data: savedConsent } = await service.from("player_profiles")
    .select("photo_display_consent_version")
    .eq("user_id", player.id)
    .maybeSingle();
  const photosMissing = Math.max(0, 4 - Number(result.photo_count ?? 0));
  const consentMissing = savedConsent?.photo_display_consent_version !== PLAYER_PROFILE_CONSENT_VERSION;
  return {
    notice: `Your details are saved. ${photosMissing ? `Upload ${photosMissing} more photo(s). ` : ""}${consentMissing ? "Acknowledge the photo display disclosure." : ""}`.trim(),
  };
}

export async function uploadPlayerPhotoAction(
  _previous: PlayerPhotoActionState,
  formData: FormData,
): Promise<PlayerPhotoActionState> {
  await assertSameOriginServerAction();
  const player = await getActivePlayer();
  if (!player) redirect("/player/login?error=session");

  const slot = Number(formData.get("slot"));
  const file = formData.get("photo");
  if (!Number.isInteger(slot) || slot < 1 || slot > 4 || !(file instanceof File)) {
    return { error: "Choose a photo for one of the four numbered slots." };
  }

  let processed: Awaited<ReturnType<typeof processPlayerPhoto>>;
  try {
    processed = await processPlayerPhoto(file);
  } catch (error) {
    return { error: error instanceof PlayerPhotoValidationError ? error.message : "This photo could not be processed." };
  }

  const service = createSupabaseServiceClient();
  const objectKey = `${player.id}/${slot}/${randomUUID()}.webp`;
  const { error: uploadError } = await service.storage.from(PLAYER_PHOTO_BUCKET).upload(objectKey, processed.buffer, {
    contentType: "image/webp",
    cacheControl: "31536000",
    upsert: false,
  });
  if (uploadError) return { error: "The photo could not be uploaded. Your previous photo is still saved." };

  const { data: previousKey, error: saveError } = await service.rpc("replace_player_profile_photo", {
    p_user_id: player.id,
    p_slot: slot,
    p_object_key: objectKey,
    p_byte_size: processed.byteSize,
    p_width: processed.width,
    p_height: processed.height,
  });
  if (saveError) {
    await service.storage.from(PLAYER_PHOTO_BUCKET).remove([objectKey]);
    return { error: "The photo could not be saved. Your previous photo is still saved." };
  }

  let cleanupPending = false;
  if (typeof previousKey === "string" && previousKey && previousKey !== objectKey) {
    const { error: cleanupError } = await service.storage.from(PLAYER_PHOTO_BUCKET).remove([previousKey]);
    cleanupPending = Boolean(cleanupError);
  }

  const { data: signed, error: signError } = await service.storage.from(PLAYER_PHOTO_BUCKET)
    .createSignedUrl(objectKey, PLAYER_PHOTO_SIGNED_URL_SECONDS);
  revalidatePath("/player/profile/setup");
  revalidatePath("/player/profile");
  if (signError || !signed?.signedUrl) {
    return { notice: cleanupPending ? "Photo saved; cleanup of the previous image will need a retry." : "Photo saved. Refresh to view it." , updatedAt: Date.now() };
  }
  return {
    signedUrl: signed.signedUrl,
    updatedAt: Date.now(),
    notice: cleanupPending ? "Photo saved. The previous image could not be removed yet." : "Photo saved.",
  };
}

