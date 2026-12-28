import { ScoringConflict } from "@/app/wrenque/server/local-scoring";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  openPairing,
  pair,
  PairingError,
} from "@/app/wrenque/server/local-pairing";

export const runtime = "nodejs";
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (message: string, status: number, code = "INVALID_REQUEST") =>
  reply({ error: { code, message } }, status);

async function handle(req: Request) {
  const host = req.headers.get("host") || "";
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.WRENQUE_LOCAL_PAIRING_ENABLED !== "true" ||
    process.env.SUPABASE_URL ||
    process.env.WRENQUE_SERVER_PERSISTENCE_ENABLED === "true" ||
    (process.env.NEXT_PUBLIC_WRENQUE_SERVER_PERSISTENCE || "disabled") !==
      "disabled" ||
    !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
  )
    return fail("Local court pairing is unavailable.", 503, "PAIRING_DISABLED");
  const op = new URL(req.url).pathname.slice("/api/pikol/".length);
  if (
    ![
      "connection",
      "organizer",
      "requests",
      "assignment/release",
      "invitations/preview",
    ].includes(op) &&
    !/^matches\/[\w-]+\/(start|actions|result)$/.test(op)
  )
    return fail("Unknown operation.", 404);
  if ((req.method === "GET") !== (op === "connection"))
    return fail("Wrong method.", 405);
  const token = req.headers
    .get("authorization")
    ?.match(/^Bearer ([\w-]{43})$/)?.[1];
  if (!token || req.headers.get("x-pikolscore-protocol") !== "1")
    return fail("Device required.", 401);
  if (op === "organizer" && req.headers.get("origin") !== "http://" + host)
    return fail("Organizer origin required.", 403);
  const raw = req.method === "POST" ? await req.text() : "";
  if (raw.length > (op === "organizer" ? 65536 : 4096))
    return fail("Request too large.", 413);
  let body;
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    return fail("Invalid JSON.", 400);
  }
  if (req.method === "POST" && body?.protocolVersion !== 1)
    return fail("Protocol version required.", 400);
  try {
    const db = openPairing(join(homedir(), ".wrenque-pairing-local.sqlite"));
    try {
      return reply(pair(db, op, token, body));
    } finally {
      db.close();
    }
  } catch (err) {
    if (err instanceof ScoringConflict)
      return fail(err.message, 409, "MATCH_CONFLICT");
    if (err instanceof PairingError)
      return fail(err.message, err.status, err.code);
    return fail("Court service unavailable. Please retry.", 503, "UNAVAILABLE");
  }
}
export { handle as GET, handle as POST };
