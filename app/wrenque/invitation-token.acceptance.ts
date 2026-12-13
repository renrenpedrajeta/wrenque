import { createHash } from "node:crypto";
import { createInvitationToken, hashInvitationToken } from "@/app/wrenque/lib/invitation-token";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const tokens = Array.from({ length: 100 }, () => createInvitationToken());
assert(new Set(tokens.map(({ token }) => token)).size === 100, "tokens must be unique");
for (const { token, verifier } of tokens) {
  assert(/^[A-Za-z0-9_-]{43}$/.test(token), "token must be a 256-bit base64url bearer token");
  assert(/^[a-f0-9]{64}$/.test(verifier), "stored verifier must be a SHA-256 hex digest");
  assert(verifier === createHash("sha256").update(token).digest("hex"), "verifier must bind to the token");
  assert(verifier !== token, "database verifier must not be the bearer token");
  assert(hashInvitationToken(token) === verifier, "acceptance hashes the same token format");
}
assert(hashInvitationToken("short") === null, "malformed links must be rejected before lookup");
console.log("PASS 100 unique 256-bit invite tokens, SHA-256 verifier storage, and malformed-token rejection");
