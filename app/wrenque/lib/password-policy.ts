const COMMON_PASSWORDS = new Set([
  "passwordpassword",
  "passwordpassword1",
  "123456789012345",
  "qwertyuiopasdfgh",
  "letmeinletmein1",
  "iloveyouiloveyou",
  "correcthorsebatterystaple",
]);

export type PasswordPolicyError = "too-short" | "too-long" | "common";

/** Supabase Auth currently applies bcrypt and rejects inputs above 72 UTF-8 bytes. */
export function passwordPolicyError(password: string): PasswordPolicyError | null {
  if ([...password].length < 15) return "too-short";
  if (Buffer.byteLength(password, "utf8") > 72) return "too-long";
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return "common";
  return null;
}
