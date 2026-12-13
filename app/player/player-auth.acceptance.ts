import assert from "node:assert/strict";
import { normalizePlayerEmail, playerEmailDigest, signPlayerChallenge, verifyPlayerChallenge } from "@/app/player/auth-core";

process.env.LOGIN_CODE_PEPPER = "phase-one-player-auth-acceptance-pepper-32-bytes";

const email = normalizePlayerEmail("  Player.One@Example.Test ");
assert.equal(email, "player.one@example.test", "email is normalized consistently");
assert.equal(normalizePlayerEmail("not an email"), null, "malformed email is rejected");
assert.equal(normalizePlayerEmail(`${"a".repeat(245)}@example.test`), null, "oversized email is rejected");
const digest = playerEmailDigest(email!);
assert.match(digest, /^[a-f0-9]{64}$/, "email is represented as a keyed digest");
assert.equal(playerEmailDigest(email!), digest, "digest is stable for challenge binding");
assert.notEqual(playerEmailDigest("other@example.test"), digest, "different emails cannot reuse the challenge digest");

const challengeCookie = signPlayerChallenge("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", digest, email!);
assert.deepEqual(verifyPlayerChallenge(challengeCookie), {
  challengeId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  digest,
  email,
}, "server-signed challenge preserves the verified email binding");
assert.equal(verifyPlayerChallenge(`${challengeCookie.slice(0, -1)}0`), null, "tampered challenge cookie is rejected");
assert.equal(verifyPlayerChallenge("forged"), null, "forged challenge cookie is rejected");
assert.equal(verifyPlayerChallenge(undefined), null, "missing challenge cookie is rejected");

console.log("Player Auth acceptance checks passed (10 assertions).");
