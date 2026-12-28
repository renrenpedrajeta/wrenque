import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openPairing, pair } from "./local-pairing";
import { actionEnvelope } from "./pikol-engine/wrenque/protocol.js";

for (const target of [11, 15, 21])
  for (const margin of [1, 2]) {
    const db = openPairing(":memory:");
    let now = 100000;
    const organizer = (action: string, data: Record<string, unknown> = {}) =>
      pair(
        db,
        "organizer",
        "owner",
        {
          action,
          name: "Cup",
          sessionId: "s",
          courtCount: 1,
          court: "court-1",
          ...data,
        },
        now,
      );
    function join(device: string) {
      const ticket = organizer("issue");
      if (!("invitation" in ticket)) throw Error("Expected ticket");
      pair(
        db,
        "requests",
        device,
        {
          inviteCode: (ticket.invitation as { inviteCode: string }).inviteCode,
          umpireDisplayName: device,
          requestId: randomUUID(),
        },
        now,
      );
      const status = organizer("status");
      if (!("courts" in status)) throw Error("Expected courts");
      organizer("approve", {
        ref: (status.courts[0] as Record<string, unknown>).ref,
      });
    }
    function view(device: string) {
      const result = pair(db, "connection", device, {}, now);
      if (!("match" in result)) throw Error("Expected connection");
      return result;
    }
    function act(device: string, type: string, team?: number) {
      const request = actionEnvelope(view(device), type, team, randomUUID());
      pair(
        db,
        "matches/m/" +
          (type === "START"
            ? "start"
            : type === "SUBMIT_RESULT"
              ? "result"
              : "actions"),
        device,
        request,
        now,
      );
    }
    join("Gwen");
    organizer("status", {
      matches: [
        {
          court: "court-1",
          matchId: "m",
          teams: [
            [1, 2],
            [3, 4],
          ].map((ids) =>
            ids.map((i) => ({ id: "p" + i, name: "Player " + i })),
          ),
          tournament: {
            round: 2,
            game: 1,
            target,
            margin,
            names: ["Riptide", "Falcons"],
          },
        },
      ],
    });
    act("Gwen", "START", 1);
    act("Gwen", "RALLY_WON", 1);
    const before = view("Gwen").match;
    assert.equal(before.rules.targetScore, target);
    assert.equal(before.rules.winBy, margin);
    now += 4000;
    pair(db, "assignment/release", "Gwen", { actionId: "leave" }, now);
    assert.equal(view("Gwen").match, null);
    now += 20000;
    join("Leslie");
    const frozen = view("Leslie").match;
    assert.deepEqual(frozen.engine, before.engine);
    assert.equal(frozen.clock.accumulatedMs, 4000);
    assert.equal(frozen.clock.status, "paused");
    assert.equal(frozen.previousUmpire, "Gwen");
    assert.throws(() => act("Leslie", "RALLY_WON", 1));
    act("Leslie", "RESUME");
    act("Leslie", "UNDO");
    for (let i = 0; i < target; i++) act("Leslie", "RALLY_WON", 1);
    act("Leslie", "SUBMIT_RESULT");
    const submitted = view("Leslie");
    organizer("confirm", {
      ref: submitted.assignment!.id,
      matchId: "m",
      version: submitted.match.version,
    });
    assert.equal(view("Leslie").match, null);
    db.close();
  }
console.log(
  "PASS replacement, pause, undo and confirmation for six tournament formats",
);
