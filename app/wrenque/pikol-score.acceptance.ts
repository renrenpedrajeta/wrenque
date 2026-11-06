import {
  endActiveSession,
  getActiveSession,
  getCourts,
  getSnapshot,
  setPikolScoreIntegrationEnabled,
  startSession,
} from "@/app/wrenque/lib/store";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const first = startSession({ name: "Pikol UI acceptance", courtCount: 4 });
assert(first, "first session should start");
assert(first.pikolScoreIntegrationEnabled === false, "new sessions default integration to off");
assert(getCourts(first).length === 4, "court list follows configured count");
assert(setPikolScoreIntegrationEnabled(true), "active session accepts enable action");
assert(getActiveSession(getSnapshot())?.pikolScoreIntegrationEnabled === true, "setting turns on for active session");
assert(setPikolScoreIntegrationEnabled(false), "active session accepts disable action");
assert(getActiveSession(getSnapshot())?.pikolScoreIntegrationEnabled === false, "setting turns off for active session");
assert(endActiveSession().ok, "session ends with no games in progress or queued");

const second = startSession({ name: "New session", courtCount: 7 });
assert(second, "a new session can start after ending the first");
assert(second.pikolScoreIntegrationEnabled === false, "setting does not carry into the next session");
assert(getCourts(second).length === 7, "court list supports another configured count");
assert(getCourts(second).map((court) => court.name).join(",") === "Court 1,Court 2,Court 3,Court 4,Court 5,Court 6,Court 7", "court identities remain session court names");
assert(setPikolScoreIntegrationEnabled(true), "second active session can enable independently");
assert(endActiveSession().ok, "second session ends cleanly");
assert(!setPikolScoreIntegrationEnabled(true), "setting cannot be changed without an active session");

console.log("PASS Pikol Score UI setting, per-session default, toggle, and court-count checks");
