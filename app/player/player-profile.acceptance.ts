import assert from "node:assert/strict";
import sharp from "sharp";
import { PLAYER_AVATAR_FRAME_DURATIONS_MS, PLAYER_PROFILE_CONSENT_VERSION, PLAYER_PROFILE_SKILLS } from "@/app/player/profile-constants";
import { processPlayerPhoto, PlayerPhotoValidationError } from "@/app/player/profile-image";
import { isPlayerProfileComplete, isPlayerProfileSkill, normalizePlayerDisplayName } from "@/app/player/profile-validation";

assert.equal(normalizePlayerDisplayName("  Ana M.  "), "Ana M.");
assert.equal(normalizePlayerDisplayName("    "), null);
assert.equal(normalizePlayerDisplayName("😀".repeat(81)), null);
assert.equal(PLAYER_PROFILE_SKILLS.length, 6);
assert.deepEqual(PLAYER_PROFILE_SKILLS.map((skill) => skill.label), [
  "Beginner", "Novice", "High Novice", "Lower Intermediate", "Advanced Intermediate", "Advanced",
]);
assert.equal(isPlayerProfileSkill("lower-intermediate"), true);
assert.equal(isPlayerProfileSkill("legacy-number-3"), false);
const completeProfile = {
  display_name: "QA Player",
  skill_level: "lower-intermediate",
  photo_display_consent_version: PLAYER_PROFILE_CONSENT_VERSION,
  photo_display_consent_at: "2026-11-21T00:00:00.000Z",
  profile_completed_at: "2026-11-21T00:00:00.000Z",
  photos: [1, 2, 3, 4].map((slot) => ({ slot, signedUrl: `https://qa.invalid/${slot}` })),
};
assert.equal(isPlayerProfileComplete(completeProfile), true);
assert.equal(isPlayerProfileComplete({ ...completeProfile, photos: completeProfile.photos.slice(0, 3) }), false);
assert.equal(isPlayerProfileComplete({ ...completeProfile, photos: completeProfile.photos.map((photo, i) => i === 1 ? { ...photo, signedUrl: null } : photo) }), false);
assert.equal(isPlayerProfileComplete({ ...completeProfile, photo_display_consent_at: null }), false);
assert.equal(isPlayerProfileComplete({ ...completeProfile, profile_completed_at: null }), false);
assert.equal(isPlayerProfileComplete(null), false);
assert.deepEqual(PLAYER_AVATAR_FRAME_DURATIONS_MS, [3750, 750, 750, 750]);
assert.equal(PLAYER_AVATAR_FRAME_DURATIONS_MS.reduce((sum, duration) => sum + duration, 0), 6000);

async function runImageTests() {
  for (const [mime, format] of [["image/jpeg", "jpeg"], ["image/png", "png"], ["image/webp", "webp"]] as const) {
    const input = await sharp({ create: { width: 120, height: 180, channels: 3, background: "#6352e8" } })
      .toFormat(format).toBuffer();
    const file = new File([new Uint8Array(input)], `photo.${format}`, { type: mime });
    const result = await processPlayerPhoto(file);
    assert.equal((await sharp(result.buffer).metadata()).format, "webp");
    assert.ok(result.width <= 800 && result.height <= 1000);
    assert.ok(result.byteSize > 0 && result.byteSize <= 2 * 1024 * 1024);
  }

  const validPng = await sharp({ create: { width: 12, height: 16, channels: 3, background: "#222222" } }).png().toBuffer();
  await assert.rejects(
    processPlayerPhoto(new File([new Uint8Array(validPng)], "spoof.jpg", { type: "image/jpeg" })),
    PlayerPhotoValidationError,
  );
  await assert.rejects(
    processPlayerPhoto(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" })),
    PlayerPhotoValidationError,
  );
  await assert.rejects(
    processPlayerPhoto(new File([new Uint8Array(validPng)], "vector.svg", { type: "image/svg+xml" })),
    PlayerPhotoValidationError,
  );
}

runImageTests().then(() => console.log("Player Profile acceptance checks passed (26 assertions, image decode/re-encode and 6-second timing)."));
