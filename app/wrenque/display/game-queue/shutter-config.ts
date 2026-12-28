export const cameraShutterConfig = {
  enabled: true,
  bladeCount: 8,
  speed: 0.3,
  baseCloseMs: 333.33,
  baseOpenMs: 383.33,
  focusMs: 350,
  captureMs: 50,
  flashFadeMs: 180,
  autofocus: true,
  flash: true,
  focusBlurPx: 4,
  recordingBlinkMs: 1000,
};

export type ShutterSettings = typeof cameraShutterConfig;
export type ShutterPhase =
  "IDLE" | "FOCUSING" | "CLOSING" | "CAPTURE" | "OPENING" | "COMPLETE";
export type DisplayScreen = "matches" | "queue" | "promo";
export const holdMs: Record<DisplayScreen, number> = {
  matches: 8000,
  queue: 12000,
  promo: 8000,
};
export const promoAssets = [
  "/display/courtside-camera.webp",
  "/landing/dinkvision.png",
  "/display/dinkvision-facebook.png",
] as const;
