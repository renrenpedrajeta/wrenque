import "server-only";

import { createHmac, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { requireVenueAdmin } from "@/app/wrenque/server/venue-access";

type OrganizerOperation = {
  op: "issue" | "status" | "approve" | "reject" | "revoke";
  session: string;
  court: string;
  generation: number;
  target?: string;
  assignment_generation?: number;
};

/** Pass the result as bound parameters to runtime_organizer using its dedicated login. */
export async function attestPikolOrganizer(operation: OrganizerOperation) {
  const venue = (await cookies()).get("wq-selected-venue")?.value;
  const key = process.env.WRENQUE_PIKOL_ORGANIZER_SIGNING_KEY;
  if (!venue || !key || !/^[a-f0-9]{64}$/i.test(key)) {
    throw new Error("Organizer pairing configuration unavailable.");
  }
  const account = await requireVenueAdmin(venue);
  const { data, error } = await account.supabase.auth.getClaims();
  const providerSession = data?.claims?.session_id;
  if (error || typeof providerSession !== "string" || data?.claims?.sub !== account.userId) {
    throw new Error("Organizer pairing authorization unavailable.");
  }
  const { op, session, court, generation, target, assignment_generation } = operation;
  const body = JSON.stringify({
    op, session, court, generation, target, assignment_generation,
    nonce: randomUUID(), aud: "wrenque-pikol-organizer", venue, actor: account.userId,
    provider_session: providerSession, exp: Math.floor(Date.now() / 1000) + 20,
  });
  return { body, signature: createHmac("sha256", Buffer.from(key, "hex")).update(body).digest() };
}
