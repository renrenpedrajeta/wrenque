import sharp from "sharp";
import { PLAYER_PHOTO_MAX_BYTES } from "@/app/player/profile-constants";

const ACCEPTED_INPUTS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

export class PlayerPhotoValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlayerPhotoValidationError";
  }
}

export async function processPlayerPhoto(file: File) {
  if (!file.size || file.size > PLAYER_PHOTO_MAX_BYTES) {
    throw new PlayerPhotoValidationError("Choose an image that is no larger than 5 MB.");
  }
  const expectedFormat = ACCEPTED_INPUTS[file.type];
  if (!expectedFormat) {
    throw new PlayerPhotoValidationError("Use a JPEG, PNG, or WebP photo.");
  }

  const input = Buffer.from(await file.arrayBuffer());
  try {
    const image = sharp(input, {
      failOn: "error",
      limitInputPixels: 40_000_000,
      sequentialRead: true,
    });
    const metadata = await image.metadata();
    if (metadata.format !== expectedFormat || !metadata.width || !metadata.height) {
      throw new PlayerPhotoValidationError("The selected file is not a valid image of the declared type.");
    }
    if (metadata.width > 8_000 || metadata.height > 8_000 || (metadata.pages ?? 1) > 1) {
      throw new PlayerPhotoValidationError("Choose a single-frame photo with dimensions no larger than 8,000 pixels per side.");
    }
    const result = await image
      .rotate()
      .resize({ width: 800, height: 1_000, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    if (result.data.byteLength > 2 * 1024 * 1024) {
      throw new PlayerPhotoValidationError("This photo could not be optimized below the 2 MB storage limit. Choose a simpler or smaller image.");
    }
    return {
      buffer: result.data,
      width: result.info.width,
      height: result.info.height,
      byteSize: result.data.byteLength,
    };
  } catch (error) {
    if (error instanceof PlayerPhotoValidationError) throw error;
    throw new PlayerPhotoValidationError("The selected file could not be decoded as a safe image.");
  }
}
