import { createHmac, randomInt, randomBytes, createHash } from "node:crypto";

export function newLoginCode() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function hashLoginCode(userId: string, code: string, pepper: string) {
  if (Buffer.byteLength(pepper) < 32) throw new Error("Login code pepper must contain at least 32 bytes.");
  if (!/^\d{6}$/.test(code)) return null;
  return createHmac("sha256", pepper).update(`${userId}:${code}`).digest("hex");
}

export function newTrustedDeviceCredential() {
  const token = randomBytes(32).toString("base64url");
  return { token, verifier: createHash("sha256").update(token).digest("hex") };
}

export function hashTrustedDeviceCredential(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}
