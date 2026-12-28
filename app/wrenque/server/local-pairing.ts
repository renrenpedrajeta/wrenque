import { scoring } from "./local-scoring";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const validId = (v: unknown): v is string =>
  typeof v === "string" && /^[\w-]{1,128}$/.test(v);
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export class PairingError extends Error {
  constructor(
    message: string,
    readonly status = 409,
    readonly code = "CONFLICT",
  ) {
    super(message);
  }
}
function check(
  ok: unknown,
  message = "Refresh the court and try again.",
): asserts ok {
  if (!ok) throw new PairingError(message);
}

export function openPairing(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS games(session TEXT,court TEXT,id TEXT,data TEXT,active INTEGER,PRIMARY KEY(session,id));
    CREATE TABLE IF NOT EXISTS decisions(session TEXT,game TEXT,version INTEGER,action TEXT,submitted TEXT,decidedAt INTEGER,PRIMARY KEY(session,game,version));
    CREATE UNIQUE INDEX IF NOT EXISTS active_game ON games(session,court) WHERE active=1;
    CREATE TABLE IF NOT EXISTS grants(ref TEXT PRIMARY KEY,generation INTEGER);
    CREATE TABLE IF NOT EXISTS actions(ref TEXT,id TEXT,payload TEXT,PRIMARY KEY(ref,id));
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, owner TEXT, name TEXT, courts INTEGER, closed INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS invites(session TEXT, court TEXT, token TEXT UNIQUE, code TEXT UNIQUE, expires INTEGER, PRIMARY KEY(session,court));
    CREATE TABLE IF NOT EXISTS devices(device TEXT PRIMARY KEY, session TEXT, court TEXT, name TEXT, status TEXT, version INTEGER, ref TEXT, expires INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS occupied ON devices(session,court) WHERE status IN ('approved','pending');
    CREATE TABLE IF NOT EXISTS retries(device TEXT, key TEXT, expires INTEGER, PRIMARY KEY(device,key));
    CREATE TABLE IF NOT EXISTS attempts(device TEXT PRIMARY KEY, count INTEGER, until INTEGER);
  `);
  return db;
}

type Input = Record<string, unknown>;
const active = "status IN ('approved','pending')";
export function pair(
  db: DatabaseSync,
  op: string,
  credential: string,
  input: Input,
  now = Date.now(),
) {
  const games = scoring(db, now);
  const device = hash(credential);
  const sql = (s: string) => db.prepare(s);
  const expiry = now + 12 * 3600000;
  if (op === "requests" || op === "invitations/preview") {
    sql("DELETE FROM attempts WHERE until<=?").run(now);
    for (const key of ["global", device]) {
      const row = sql(
        "INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(device) DO UPDATE SET count=count+1 RETURNING count",
      ).get(key, now + 60000);
      if (Number(row?.count) > (key === "global" ? 240 : 30))
        throw new PairingError(
          "Too many attempts. Wait one minute.",
          429,
          "RATE_LIMITED",
        );
    }
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    sql("DELETE FROM invites WHERE expires<=?").run(now);
    sql("DELETE FROM retries WHERE expires<=?").run(now);
    for (const d of sql(
      "SELECT session,court,name FROM devices WHERE expires<=? AND status='approved'",
    ).all(now))
      games.pause(String(d.session), String(d.court), String(d.name));
    sql("DELETE FROM devices WHERE expires<=?").run(now);
    const result = op === "organizer" ? organizer() : umpire();
    db.exec("COMMIT");
    return { protocolVersion: 1, ...result };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  function organizer() {
    const { sessionId: s, name, courtCount: n, court, action, ref } = input;
    check(
      validId(s) &&
        typeof name === "string" &&
        name.trim() &&
        name.length <= 60 &&
        typeof n === "number" &&
        Number.isInteger(n) &&
        n >= 1 &&
        n <= 12,
    );
    sql(
      "INSERT OR IGNORE INTO sessions(id,owner,name,courts) VALUES(?,?,?,?)",
    ).run(s, device, name, n);
    const session = sql("SELECT * FROM sessions WHERE id=? AND owner=?").get(
      s,
      device,
    );
    check(session, "This session belongs to another organizer.");
    check(
      session.closed !== 1 || action === "close",
      "This session has ended.",
    );
    const info = () => ({
      suspended: sql(
        "SELECT court FROM games WHERE session=? AND active=1 AND NOT EXISTS (SELECT 1 FROM devices WHERE devices.session=games.session AND devices.court=games.court AND devices.status='approved')",
      )
        .all(s)
        .map((row) => ({
          court: row.court,
          match: games.summaryFor(s, String(row.court)),
        })),
      courts: sql(
        "SELECT court,name,status,ref FROM devices WHERE session=? AND " +
          active,
      )
        .all(s)
        .map((row) => ({
          ...row,
          match:
            row.status === "approved"
              ? games.summaryFor(s, String(row.court))
              : null,
        })),
    });
    if (action === "close" || action === "disable") {
      for (const d of sql(
        "SELECT court,name FROM devices WHERE session=? AND status='approved'",
      ).all(s))
        games.pause(s, String(d.court), String(d.name));
      sql("DELETE FROM invites WHERE session=?").run(s);
      sql(
        "UPDATE devices SET status=?,version=version+1 WHERE session=? AND " +
          active,
      ).run(action === "close" ? "session_closed" : "revoked", s);
      sql("UPDATE sessions SET closed=? WHERE id=?").run(
        action === "close" ? 1 : 2,
        s,
      );
      return info();
    }
    check(
      session.courts === n && session.name === name,
      "The session details have changed.",
    );
    if (action === "enable") {
      sql("UPDATE sessions SET closed=0 WHERE id=?").run(s);
      return info();
    }
    check(session.closed !== 2, "Pairing is disabled for this session.");
    if (action === "status") {
      const confirmed =
        input.matches !== undefined
          ? games.assign(s, n, input.matches, input.settled)
          : [];
      return { ...info(), confirmed };
    }
    check(
      typeof court === "string" &&
        /^court-([1-9]|1[0-2])$/.test(court) &&
        Number(court.slice(6)) <= n,
    );
    if (action === "confirm" || action === "review")
      return { decision: games.decide(s, court, ref, input), ...info() };
    if (action === "manual") {
      games.manual(s, court, input);
      return info();
    }
    if (action === "issue") {
      check(
        !sql(
          "SELECT 1 FROM devices WHERE session=? AND court=? AND " + active,
        ).get(s, court),
        "This court already has an umpire or request.",
      );
      const invitationToken = randomBytes(32).toString("base64url");
      const inviteCode = Array.from(
        { length: 8 },
        () => alphabet[randomInt(alphabet.length)],
      ).join("");
      const expiresAt = now + 300000;
      sql(
        "INSERT INTO invites VALUES(?,?,?,?,?) ON CONFLICT(session,court) DO UPDATE SET token=excluded.token,code=excluded.code,expires=excluded.expires",
      ).run(s, court, hash(invitationToken), hash(inviteCode), expiresAt);
      return {
        ...info(),
        invitation: { invitationToken, inviteCode, expiresAt },
      };
    }
    check(
      validId(ref) &&
        (action === "approve" || action === "reject" || action === "revoke"),
    );
    if (action === "revoke") {
      const old = sql(
        "SELECT name FROM devices WHERE session=? AND court=? AND ref=? AND status='approved'",
      ).get(s, court, ref);
      if (old) games.pause(s, court, String(old.name));
    }
    if (action === "approve") games.takeover(s, court);
    const status =
      action === "approve"
        ? "approved"
        : action === "reject"
          ? "rejected"
          : "revoked";
    check(
      sql(
        "UPDATE devices SET status=?,version=version+1 WHERE session=? AND court=? AND ref=? AND status=?",
      ).run(status, s, court, ref, action === "revoke" ? "approved" : "pending")
        .changes === 1,
    );
    return info();
  }

  function context(s: string, c: string) {
    return {
      organization: { id: "wrenque-local", name: "Wrenque Open Play" },
      session: {
        id: s,
        name: sql("SELECT name FROM sessions WHERE id=?").get(s)?.name,
      },
      court: { id: c, name: "Court " + c.slice(6) },
    };
  }
  function connection() {
    const seat = games.seat(device);
    const d = sql("SELECT * FROM devices WHERE device=?").get(device);
    return {
      serverTime: new Date(now).toISOString(),
      status: d?.status ?? "unpaired",
      connectionVersion: d?.version ?? 0,
      context: d ? context(String(d.session), String(d.court)) : null,
      match: seat ? games.view(seat) : null,
      assignment:
        d?.status === "approved"
          ? { id: d.ref, generation: seat?.generation, umpireName: d.name }
          : null,
    };
  }
  function umpire() {
    if (op.startsWith("matches/")) {
      games.command(device, op, input);
      return connection();
    }
    if (op === "connection") return connection();
    if (op === "requests" || op === "assignment/release") {
      const key = op === "requests" ? input.requestId : input.actionId;
      check(validId(key));
      if (
        !sql("INSERT OR IGNORE INTO retries VALUES(?,?,?)").run(
          device,
          op + ":" + key,
          expiry,
        ).changes
      )
        return connection();
      if (op === "assignment/release") {
        const seat = games.seat(device);
        if (seat) games.pause(seat.session, seat.court, seat.name);
        sql(
          "UPDATE devices SET status='released',version=version+1 WHERE device=? AND " +
            active,
        ).run(device);
        return connection();
      }
    }
    check(
      op === "requests" || op === "invitations/preview",
      "Unsupported operation.",
    );
    const { inviteCode, invitationToken, umpireDisplayName } = input;
    const code = inviteCode !== undefined;
    check(
      code
        ? invitationToken === undefined &&
            typeof inviteCode === "string" &&
            /^[A-HJ-NP-Z2-9]{8}$/.test(inviteCode)
        : typeof invitationToken === "string" &&
            /^[\w-]{43}$/.test(invitationToken),
      "Invalid invitation.",
    );
    const invite = sql(
      "SELECT * FROM invites WHERE " + (code ? "code" : "token") + "=?",
    ).get(hash(String(code ? inviteCode : invitationToken)));
    if (!invite)
      throw new PairingError(
        "Invitation expired, replaced or already used. Ask for a new code.",
        410,
        "INVALID_INVITATION",
      );
    if (op === "invitations/preview")
      return {
        context: context(String(invite.session), String(invite.court)),
        expiresAt: new Date(Number(invite.expires)).toISOString(),
      };
    check(
      typeof umpireDisplayName === "string" &&
        umpireDisplayName.trim() &&
        umpireDisplayName.length <= 80 &&
        !/\p{Cc}/u.test(umpireDisplayName),
      "Invalid name.",
    );
    check(
      !sql("SELECT 1 FROM devices WHERE device=? AND " + active).get(device),
      "Disconnect from your current court first.",
    );
    sql("DELETE FROM invites WHERE session=? AND court=?").run(
      String(invite.session),
      String(invite.court),
    );
    sql(`INSERT INTO devices VALUES(?,?,?,?,'pending',1,?,?) ON CONFLICT(device) DO UPDATE SET
      session=excluded.session,court=excluded.court,name=excluded.name,status='pending',version=version+1,ref=excluded.ref,expires=excluded.expires`).run(
      device,
      String(invite.session),
      String(invite.court),
      umpireDisplayName.trim(),
      randomUUID(),
      expiry,
    );
    return connection();
  }
}
