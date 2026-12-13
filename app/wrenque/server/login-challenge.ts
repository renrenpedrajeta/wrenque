import "server-only";

import { newLoginCode, hashLoginCode as hashLoginCodeWithPepper, hashTrustedDeviceCredential, newTrustedDeviceCredential } from "@/app/wrenque/lib/login-challenge-crypto";

export { newLoginCode, hashTrustedDeviceCredential, newTrustedDeviceCredential };

export function hashLoginCode(userId: string, code: string) {
  const pepper = process.env.LOGIN_CODE_PEPPER;
  if (!pepper || Buffer.byteLength(pepper) < 32) throw new Error("Login verification is not configured.");
  return hashLoginCodeWithPepper(userId, code, pepper);
}
