import { passwordPolicyError } from "@/app/wrenque/lib/password-policy";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

assert(passwordPolicyError("short") === "too-short", "reject passwords shorter than 15 characters");
assert(passwordPolicyError("a".repeat(64)) === null, "accept 64-character passwords");
assert(passwordPolicyError("a".repeat(72)) === null, "accept passwords up to the 72-byte provider limit");
assert(passwordPolicyError("a".repeat(73)) === "too-long", "reject input over the provider byte limit");
assert(passwordPolicyError("many words form a passphrase") === null, "allow passphrases with spaces");
assert(passwordPolicyError("PasswordPassword") === "common", "reject the explicit common-password blocklist");
assert(passwordPolicyError("       all spaces       ") === null, "do not require character composition rules");

console.log("PASS password minimum, 64+ support, provider cap, common blocklist, and passphrase policy");
