"use client";

import { createContext, useContext, useEffect, useState, useRef } from "react";
import {
  getSnapshot,
  getCourts,
  getActiveSession,
  getPlayer,
} from "../lib/store";
import { scheduledGames, gameKey } from "../lib/pikol-tournament";
import type { Score } from "../lib/local-pairing-client";
import { recordConfirmed } from "./pikol-live-score";
import QRCode from "qrcode";
import Modal from "@/app/wrenque/components/modal";
import {
  manageCourt,
  type CourtAccess,
  type LocalSession,
  type Invitation,
} from "../lib/local-pairing-client";

export const CourtConnections = createContext<CourtAccess[]>([]);
export function useCourtConnections(session: LocalSession | null) {
  const [snapshot, setSnapshot] = useState<{
    id: string;
    rows: CourtAccess[];
    suspended?: { court: string; match: Score }[];
  }>();
  const [error, setError] = useState("");
  const { id, name, courtCount } = session || {};
  const seq = useRef(0);
  useEffect(() => {
    if (!id || !name || !courtCount) return;
    async function refresh() {
      const request = ++seq.current;
      try {
        const state = getSnapshot();
        const current = getActiveSession(state);
        if (current?.id !== id || !current?.pikolScoreIntegrationEnabled)
          return;
        const matches = getCourts(current).flatMap(({ id: court, match }) =>
          match && !match.kingQueenAssignmentId
            ? [
                {
                  court,
                  matchId: match.id,
                  teams: [match.teamA, match.teamB].map((team) =>
                    team.map((player) => ({
                      id: player,
                      name: getPlayer(state, player)?.name,
                    })),
                  ),
                },
              ]
            : [],
        );
        const settled = current.matches
          .filter((m) => m.status !== "live")
          .slice(-100)
          .map((m) => m.id);
        const payload = current.tournament
          ? scheduledGames(current, state)
          : { matches, settled };
        // A forced exit archives live games before Open Play resumes.
        for (const archive of (current.tournamentArchives ?? []).slice(-5)) {
          for (const [key, record] of Object.entries(
            archive.tournament.play?.records ?? {},
          )) {
            if (record.status === "live")
              payload.settled.push(gameKey(key, record.started));
          }
        }
        const result = await manageCourt(
          { id: id!, name: name!, courtCount: courtCount! },
          "status",
          undefined,
          undefined,
          payload,
        );
        if (!stopped && request === seq.current) {
          result.confirmed?.forEach(recordConfirmed);
          setSnapshot({
            id: id!,
            rows: result.courts,
            suspended: result.suspended,
          });
          setError("");
        }
      } catch (e) {
        if (!stopped && request === seq.current)
          setError(e instanceof Error ? e.message : "Pairing unavailable.");
      }
    }
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const poll = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, name, courtCount]);
  return {
    suspended: snapshot?.id === id ? snapshot?.suspended : undefined,
    ready: Boolean(snapshot && snapshot.id === id && !error),
    rows: snapshot && snapshot.id === id ? snapshot.rows : [],
    error,
    update: (next: CourtAccess[]) => {
      if (!id) return;
      seq.current++;
      setSnapshot((old) => ({ id, rows: next, suspended: old?.suspended }));
      setError("");
    },
  };
}

export default function PikolQrModal({
  session,
  court,
  onClose,
  update,
}: {
  session: LocalSession;
  court: string;
  onClose: () => void;
  update: (next: CourtAccess[]) => void;
}) {
  const row = useContext(CourtConnections).find((r) => r.court === court);
  const [invite, setInvite] = useState<(Invitation & { qr: string }) | null>(
    null,
  );
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRef, setConfirmRef] = useState("");
  const courtName = "Court " + court.slice(6);
  useEffect(() => {
    if (!invite) return;
    const timer = setInterval(
      () =>
        setSeconds(
          Math.max(0, Math.ceil((invite.expiresAt - Date.now()) / 1000)),
        ),
      500,
    );
    return () => clearInterval(timer);
  }, [invite]);
  async function act(action: string) {
    setBusy(true);
    setError("");
    try {
      const result = await manageCourt(session, action, court, row?.ref);
      update(result.courts);
      const ticket = result.invitation;
      if (ticket) {
        const qr = await QRCode.toDataURL(
          JSON.stringify({
            type: "wrenque.court-invitation",
            version: 1,
            invitationToken: ticket.invitationToken,
          }),
          { width: 320, margin: 4 },
        );
        setInvite({ ...ticket, qr });
        setSeconds(Math.ceil((ticket.expiresAt - Date.now()) / 1000));
      } else if (action !== "approve") onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const button = (label: string, action: string, primary = false) => (
    <button
      type="button"
      disabled={busy}
      className={"wq-btn " + (primary ? "wq-btn-primary" : "wq-btn-soft")}
      onClick={() => act(action)}
    >
      {label}
    </button>
  );
  return (
    <Modal title="Connect KitchenScore" onClose={onClose}>
      <div className="flex flex-col items-center gap-4 text-center text-sm text-wq-ink-soft">
        <p>
          {session.name} · <strong className="text-wq-ink">{courtName}</strong>
        </p>
        {row?.status === "pending" ? (
          <>
            <h3 className="text-lg font-bold text-wq-ink">
              {row.name} wants to umpire {courtName}.
            </h3>
            <p>Confirm the umpire’s name before granting access.</p>
            <div className="flex gap-3">
              {button("Reject", "reject")}
              {button("Approve", "approve", true)}
            </div>
          </>
        ) : row ? (
          <>
            <h3 className="text-lg font-bold text-emerald-700">
              {row.name} connected
            </h3>
            <p>
              {row.match
                ? row.match.status === "assigned"
                  ? "Match assigned"
                  : row.match.status === "result_pending"
                    ? "Awaiting confirmation"
                    : "Scoring in progress"
                : "Awaiting next match"}
            </p>
            {confirmRef === row.ref ? (
              <div className="flex gap-2">
                <button
                  className="wq-btn wq-btn-soft"
                  onClick={() => setConfirmRef("")}
                >
                  Cancel
                </button>
                {button("Confirm disconnect", "revoke")}
              </div>
            ) : (
              <button
                className="wq-btn wq-btn-soft"
                onClick={() => setConfirmRef(row.ref)}
              >
                Disconnect umpire
              </button>
            )}
          </>
        ) : (
          <>
            <p>
              Open Organization Umpire in KitchenScore. Scan the QR or enter the
              invite code, then approve the request here.
            </p>
            {invite && seconds > 0 ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={invite.qr}
                  width={240}
                  height={240}
                  alt={"KitchenScore invitation for " + courtName}
                />
                <strong className="font-mono text-2xl tracking-widest text-wq-ink">
                  {invite.inviteCode.slice(0, 4)}-{invite.inviteCode.slice(4)}
                </strong>
                <p>
                  Expires in {Math.floor(seconds / 60)}:
                  {String(seconds % 60).padStart(2, "0")}
                </p>
              </>
            ) : invite ? (
              <p>Invitation expired.</p>
            ) : null}
            {button(
              invite ? "Replace invitation" : "Generate QR and code",
              "issue",
              true,
            )}
            <p className="text-xs">
              Generating a new invitation replaces the previous one.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
