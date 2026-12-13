import { hashLoginCode, hashTrustedDeviceCredential, newLoginCode, newTrustedDeviceCredential } from "@/app/wrenque/lib/login-challenge-crypto";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const pepper = "local-test-pepper-with-at-least-32-bytes";
const userId = "12345678-1234-4234-8234-123456789abc";
const codes = Array.from({ length: 100 }, newLoginCode);
assert(codes.every((code) => /^\d{6}$/.test(code)), "codes are always six digits including leading zeroes");
assert(new Set(codes).size > 90, "CSPRNG code sample has expected variety");
const codeHash = hashLoginCode(userId, "004207", pepper);
assert(typeof codeHash === "string" && /^[0-9a-f]{64}$/.test(codeHash), "code stored as a SHA-256 HMAC digest");
assert(hashLoginCode(userId, "004207", pepper) === codeHash, "code HMAC is stable for verification");
assert(hashLoginCode("different-user", "004207", pepper) !== codeHash, "code HMAC is bound to the account");
assert(hashLoginCode(userId, "4207", pepper) === null, "malformed codes are rejected");
let weakPepperRejected = false;
try { hashLoginCode(userId, "004207", "too-short"); } catch { weakPepperRejected = true; }
assert(weakPepperRejected, "weak pepper is rejected");
const device = newTrustedDeviceCredential();
assert(/^[A-Za-z0-9_-]{43}$/.test(device.token), "trusted-device bearer has 256 bits of entropy");
assert(device.verifier === hashTrustedDeviceCredential(device.token), "only the one-way verifier is stored");
assert(device.token !== device.verifier, "raw credential is not the database verifier");
assert(hashTrustedDeviceCredential("invalid") === null, "malformed device credentials are rejected");

console.log("PASS login challenge and trusted-device cryptographic acceptance checks");
