import { changeClock } from "./pikol-engine/elapsed-clock.js";
import type { DatabaseSync } from "node:sqlite";
import {
  createAssignedMatch,
  applyScoringAction,
  publicMatch,
} from "./pikol-engine/wrenque/scoring.js";
import { RULES_VERSION } from "./pikol-engine/wrenque/protocol.js";

type Input = Record<string, unknown>;
type Match = ReturnType<typeof createAssignedMatch> & {
  submittedBy?: string;
  previousUmpire?: string;
  tournament?: { round: number; game: number };
  manual?: boolean;
};
type Seat = {
  session: string;
  court: string;
  ref: string;
  name: string;
  generation: number;
};
export class ScoringConflict extends Error {}
function requireValid(
  ok: unknown,
  message = "The match changed. Refresh and try again.",
): asserts ok {
  if (!ok) throw new ScoringConflict(message);
}
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[\w-]{1,128}$/.test(v);

// All reads and writes run inside the pairing transaction.
export function scoring(db: DatabaseSync, now: number) {
  const sql = (s: string) => db.prepare(s);
  function read(session: string, court: string): Match | null {
    const row = sql(
      "SELECT data FROM games WHERE session=? AND court=? AND active=1",
    ).get(session, court);
    return row ? JSON.parse(String(row.data)) : null;
  }
  function save(session: string, court: string, m: Match, active = 1) {
    sql(
      "INSERT INTO games(session,court,id,data,active) VALUES(?,?,?,?,?) ON CONFLICT(session,id) DO UPDATE SET data=excluded.data,active=excluded.active",
    ).run(session, court, m.id, JSON.stringify(m), active);
    sql(
      "UPDATE devices SET version=version+1 WHERE session=? AND court=? AND status='approved'",
    ).run(session, court);
  }
  function seat(device: string): Seat | null {
    const d = sql(
      "SELECT * FROM devices WHERE device=? AND status='approved'",
    ).get(device);
    if (!d) return null;
    sql("INSERT OR IGNORE INTO grants(ref,generation) VALUES(?,?)").run(
      d.ref!,
      d.version!,
    );
    return {
      session: String(d.session),
      court: String(d.court),
      ref: String(d.ref),
      name: String(d.name),
      generation: Number(
        sql("SELECT generation FROM grants WHERE ref=?").get(d.ref!)
          ?.generation,
      ),
    };
  }
  function assign(s: string, n: number, items: unknown, settled: unknown) {
    // Wrenque can finish a game manually after a disconnect. Never offer it again.
    if (Array.isArray(settled)) {
      for (const matchId of settled) {
        requireValid(id(matchId));
        const row = sql(
          "SELECT court FROM games WHERE session=? AND id=? AND active=1",
        ).get(s, matchId);
        if (row) {
          const court = String(row.court);
          const game = read(s, court);
          if (game) save(s, court, game, 0);
        }
      }
    }
    requireValid(Array.isArray(items) && items.length <= n);
    const confirmed: ReturnType<typeof summary>[] = [];
    for (const entry of items) {
      const { court, matchId, teams, tournament } = entry || {};
      requireValid(
        typeof court === "string" &&
          /^court-([1-9]|1[0-2])$/.test(court) &&
          Number(court.slice(6)) <= n &&
          id(matchId),
      );
      const stored = sql(
        "SELECT court,active,data FROM games WHERE session=? AND id=?",
      ).get(s, matchId);
      if (stored) {
        requireValid(stored.court === court);
        if (!stored.active) {
          const game = JSON.parse(String(stored.data));
          if (game.status === "completed") confirmed.push(summary(game));
        }
        continue;
      }
      if (
        !sql(
          "SELECT 1 FROM devices WHERE session=? AND court=? AND status='approved'",
        ).get(s, court)
      )
        continue;
      requireValid(
        Array.isArray(teams) &&
          teams.length === 2 &&
          teams.every((t) => Array.isArray(t) && t.length === 2),
      );
      if (tournament)
        requireValid(
          Number.isSafeInteger(tournament.round) &&
            tournament.round > 0 &&
            Number.isSafeInteger(tournament.game) &&
            tournament.game > 0 &&
            [11, 15, 21].includes(tournament.target) &&
            [1, 2].includes(tournament.margin) &&
            Array.isArray(tournament.names) &&
            tournament.names.length === 2 &&
            tournament.names.every(
              (name: unknown) =>
                typeof name === "string" && name.trim() && name.length <= 200,
            ),
          "Invalid tournament schedule or rules.",
        );
      const roster = teams.map((players: Input[], i) => ({
        id: "team-" + i,
        name: tournament ? tournament.names[i] : i ? "Team B" : "Team A",
        players: players.map((p) => {
          requireValid(
            p &&
              id(p.id) &&
              typeof p.name === "string" &&
              p.name.trim() &&
              p.name.length <= 200,
            "Invalid player details.",
          );
          return { id: p.id, name: p.name };
        }),
      }));
      requireValid(
        new Set(roster.flatMap((t) => t.players.map((p) => p.id))).size === 4,
        "Four different players are required.",
      );
      const previous = read(s, court);
      if (previous) {
        requireValid(
          previous.status !== "result_pending",
          "Confirm the previous result first.",
        );
        save(s, court, previous, 0);
      }
      save(s, court, {
        ...(tournament
          ? { tournament: { round: tournament.round, game: tournament.game } }
          : {}),
        ...createAssignedMatch({
          id: matchId,
          teams: roster,
          rules: {
            rulesVersion: RULES_VERSION,
            scoringType: "side-out",
            format: "doubles",
            targetScore: tournament?.target ?? 11,
            winBy: tournament?.margin ?? 2,
            tournament: Boolean(tournament),
            initialServingTeam: 0,
          },
        }),
      });
    }
    return confirmed;
  }
  function summary(m: Match) {
    return {
      id: m.id,
      status: m.status,
      version: m.version,
      scores: m.engine.scores,
      winner: m.engine.winner,
      clock: m.clock,
      submittedBy: m.submittedBy,
      previousUmpire: m.previousUmpire,
      manual: m.manual,
      tournament: m.tournament,
    };
  }
  function decide(s: string, court: string, ref: unknown, input: Input) {
    requireValid(
      (ref === "unattended" &&
        !sql(
          "SELECT 1 FROM devices WHERE session=? AND court=? AND status='approved'",
        ).get(s, court)) ||
        (id(ref) &&
          sql(
            "SELECT 1 FROM devices WHERE session=? AND court=? AND ref=? AND status='approved'",
          ).get(s, court, ref)),
    );
    requireValid(id(input.matchId));
    const row = sql(
      "SELECT data FROM games WHERE session=? AND court=? AND id=?",
    ).get(s, court, input.matchId);
    requireValid(row);
    const m: Match = JSON.parse(String(row.data));
    if (m.status === "completed" && input.action === "confirm")
      return summary(m);
    requireValid(
      m.id === read(s, court)?.id &&
        m.version === input.version &&
        m.status === "result_pending",
    );
    sql("INSERT INTO decisions VALUES(?,?,?,?,?,?)").run(
      s,
      m.id,
      m.version,
      String(input.action),
      JSON.stringify(summary(m)),
      now,
    );
    m.version++;
    if (input.action === "confirm") {
      m.status = "completed";
      save(s, court, m, 0);
    } else {
      m.status = "live";
      m.canUndo = m.history.length > 0;
      delete m.submittedBy;
      Reflect.deleteProperty(m, "result");
      save(s, court, m);
    }
    return summary(m);
  }
  function command(device: string, op: string, body: Input) {
    const d = seat(device);
    requireValid(
      d &&
        body.assignmentId === d.ref &&
        body.assignmentGeneration === d.generation,
      "Court access changed.",
    );
    const m = read(d.session, d.court);
    requireValid(m && body.matchId === m.id && id(body.actionId));
    const a = body.action as Input;
    requireValid(
      a &&
        typeof a.type === "string" &&
        [
          "START",
          "RALLY_WON",
          "UNDO",
          "PAUSE",
          "RESUME",
          "SUBMIT_RESULT",
        ].includes(a.type),
    );
    const path =
      a.type === "START"
        ? "start"
        : a.type === "SUBMIT_RESULT"
          ? "result"
          : "actions";
    requireValid(op === "matches/" + m.id + "/" + path);
    if (a.type === "RALLY_WON" || a.team !== undefined)
      requireValid(a.team === 0 || a.team === 1);
    const key = JSON.stringify([
      m.id,
      body.expectedMatchVersion,
      a.type,
      a.team,
    ]);
    const old = sql("SELECT payload FROM actions WHERE ref=? AND id=?").get(
      d.ref,
      body.actionId,
    );
    if (old) {
      requireValid(old.payload === key);
      return;
    }
    requireValid(body.expectedMatchVersion === m.version);
    if (a.type === "PAUSE") requireValid(m.clock.status === "running");
    if (a.type === "RESUME") requireValid(m.clock.status === "paused");
    let next: Match;
    try {
      next = applyScoringAction(m, body, now);
    } catch {
      throw new ScoringConflict(
        "Action unavailable. Check the latest score and try again.",
      );
    }
    if (a.type === "RESUME") delete next.previousUmpire;
    if (a.type === "SUBMIT_RESULT") next.submittedBy = d.name;
    sql("INSERT INTO actions VALUES(?,?,?)").run(d.ref, body.actionId, key);
    save(d.session, d.court, next);
  }
  function pause(session: string, court: string, name: string) {
    const m = read(session, court);
    if (!m || m.status !== "live" || m.engine.gameOver) return;
    m.clock = changeClock(m.clock, "pause", now);
    m.previousUmpire = name;
    delete m.manual;
    m.version++;
    save(session, court, m);
  }
  function manual(session: string, court: string, input: Input) {
    const m = read(session, court);
    requireValid(
      m &&
        m.status === "live" &&
        !m.engine.gameOver &&
        m.id === input.matchId &&
        m.version === input.version &&
        m.clock.status === "paused",
    );
    requireValid(
      !sql(
        "SELECT 1 FROM devices WHERE session=? AND court=? AND status='approved'",
      ).get(session, court),
    );
    m.clock = changeClock(m.clock, "resume", now);
    m.manual = true;
    m.version++;
    save(session, court, m);
  }
  function takeover(session: string, court: string) {
    const m = read(session, court);
    if (m?.manual) pause(session, court, "Organizer");
  }
  return {
    pause,
    manual,
    takeover,
    assign,
    decide,
    command,
    seat,
    view: (d: Seat) => {
      const m = read(d.session, d.court);
      return m ? publicMatch(m) : null;
    },
    summaryFor: (s: string, c: string) => {
      const m = read(s, c);
      return m ? summary(m) : null;
    },
  };
}
