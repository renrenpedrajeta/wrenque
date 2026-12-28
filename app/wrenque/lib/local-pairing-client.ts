import type { Session } from "./store";

export type Score = {
  id: string;
  version: number;
  status: "assigned" | "live" | "result_pending" | "completed";
  scores: [number, number];
  winner: 0 | 1 | null;
  submittedBy?: string;
  previousUmpire?:string;
  manual?:boolean;
  tournament?:{round:number;game:number};
  clock: { status: string; startedAt: number | null; accumulatedMs: number };
};
export type CourtAccess = {
  court: string;
  name: string;
  status: "pending" | "approved";
  ref: string;
  match?: Score;
};
export type Invitation = {
  invitationToken: string;
  inviteCode: string;
  expiresAt: number;
};
export type LocalSession = Pick<Session, "id" | "name" | "courtCount">;
export const ownerKey = (id: string) => "wrenque.pikol.owner." + id;

export async function manageCourt(
  session: LocalSession,
  action: string,
  court?: string,
  ref?: string,
  extra?: {
    settled?: string[];
    matches?: unknown[];
    matchId?: string;
    version?: number;
  },
): Promise<{
  courts: CourtAccess[];
  suspended?:{court:string;match:Score}[];
  confirmed?: Score[];
  decision?: Score;
  invitation?: Invitation;
}> {
  const key = ownerKey(session.id);
  let owner = localStorage.getItem(key);
  if (!owner) {
    owner = btoa(
      String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
    )
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .slice(0, 43);
    localStorage.setItem(key, owner);
  }
  const response = await fetch("/api/pikol/organizer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + owner,
      "X-PikolScore-Protocol": "1",
    },
    body: JSON.stringify({
      ...extra,
      protocolVersion: 1,
      action,
      sessionId: session.id,
      name: session.name,
      courtCount: session.courtCount,
      court,
      ref,
    }),
    signal: AbortSignal.timeout(8000),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      result.error?.message || "Could not reach the pairing service.",
    );
  return result;
}
