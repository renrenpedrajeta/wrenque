import { createHmac, timingSafeEqual } from "node:crypto";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function pepper() {
  const value = process.env.LOGIN_CODE_PEPPER?.trim();
  if (!value || Buffer.byteLength(value, "utf8") < 32) {
    throw new Error("Player authentication signing is not configured.");
  }
  return value;
}

export function normalizePlayerEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return null;
  return email;
}

export function playerEmailDigest(email: string) {
  return createHmac("sha256", pepper()).update(`wrenque-player-email:v1:${email}`).digest("hex");
}

function challengeSignature(challengeId: string, digest: string, email: string) {
  return createHmac("sha256", pepper()).update(`wrenque-player-challenge:v1:${challengeId}:${digest}:${email}`).digest("hex");
}

export function signPlayerChallenge(challengeId: string, digest: string, email: string) {
  const encodedEmail = Buffer.from(email, "utf8").toString("base64url");
  return `${challengeId}.${digest}.${encodedEmail}.${challengeSignature(challengeId, digest, email)}`;
}

export function verifyPlayerChallenge(value: string | undefined) {
  if (!value) return null;
  const match = value.match(/^([0-9a-f-]{36})\.([0-9a-f]{64})\.([A-Za-z0-9_-]{1,340})\.([0-9a-f]{64})$/);
  if (!match) return null;
  const challengeId = match[1]!;
  const digest = match[2]!;
  const encodedEmail = match[3]!;
  const signature = match[4]!;
  let email: string;
  try { email = Buffer.from(encodedEmail, "base64url").toString("utf8"); } catch { return null; }
  if (normalizePlayerEmail(email) !== email || playerEmailDigest(email) !== digest) return null;
  const expected = Buffer.from(challengeSignature(challengeId, digest, email), "hex");
  const actual = Buffer.from(signature, "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return { challengeId, digest, email };
}

