import assert from "node:assert/strict";
import { openPairing, pair, PairingError } from "./local-pairing";

const db = openPairing(":memory:");
const session = { sessionId: "qa", name: "Local Open Play", courtCount: 4 };
function issue(court = "court-1") {
  const result = pair(db, "organizer", "owner", { ...session, action: "issue", court }, 0);
  if (!("invitation" in result)) throw Error("Expected invitation");
  return result.invitation as { inviteCode: string; invitationToken: string };
}
const preview = (inviteCode: string, time: number) =>
  pair(db, "invitations/preview", "umpire", { inviteCode }, time);
const first = issue();
const second = issue();
assert.throws(() => preview(first.inviteCode, 1), PairingError);
assert.throws(() => pair(db, "invitations/preview", "umpire", { invitationToken: first.invitationToken }, 1), PairingError);
assert.throws(() => issue("court-5"), PairingError);
assert.doesNotThrow(() => preview(second.inviteCode, 299999));
assert.throws(() => preview(second.inviteCode, 300000), PairingError);
assert.throws(() => pair(db, "requests", "umpire", {
  invitationToken: second.invitationToken, requestId: "r", umpireDisplayName: "Gwen",
}, 300000), PairingError);
for (let i=0; i<30; i++) assert.throws(() => preview("AAAAAAAA", 400000), PairingError);
assert.throws(() => preview("AAAAAAAA", 400000), { status: 429 });
db.close();
console.log("PASS invitation replacement, expiry, court limits and rate limiting");
