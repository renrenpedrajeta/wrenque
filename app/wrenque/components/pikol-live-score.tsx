"use client";

import { useState } from "react";
import {
  manageCourt,
  type CourtAccess,
  type LocalSession,
  type Score,
} from "../lib/local-pairing-client";
import { confirmScheduled } from "../lib/pikol-tournament";
import { completeGame } from "../lib/store";
import { MatchTimer } from "./match-timer";

export function recordConfirmed(score: Score) {
  if (score.status !== "completed" || score.winner === null) return false;
  if (score.tournament) return confirmScheduled(score);
  return completeGame(score.id, score.winner === 0 ? "A" : "B", score.scores);
}

export function ScoreStatus({ score }: { score?: Score }) {
  if (!score) return <>Connecting…</>;
  if (score.status === "assigned") return <>Assigned</>;
  if (score.status === "result_pending") return <>Review result</>;
  if (score.winner !== null) return <>Game over</>;
  if (score.clock.status === "paused") return <>Paused</>;
  return (
    <>
      LIVE{" "}
      <MatchTimer
        startedAt={new Date(
          (score.clock.startedAt ?? 0) - score.clock.accumulatedMs,
        ).toISOString()}
        className="tabular-nums"
      />
    </>
  );
}

export function PikolLiveScore({
  access,
  session,
  matchId,
}: {
  access: CourtAccess;
  session: LocalSession;
  matchId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState("");
  const score = access.match;
  if (!score || score.id !== matchId)
    return (
      <p className="mt-4 text-sm text-wq-ink-soft">
        Sending players to {access.name}…
      </p>
    );
  const pending = score.status === "result_pending";
  async function decide(action: "review" | "confirm", current: Score) {
    setBusy(true);
    setError("");
    try {
      const result = await manageCourt(
        session,
        action,
        access.court,
        access.ref,
        { matchId, version: current.version },
      );
      if (action === "confirm" && result.decision)
        recordConfirmed(result.decision);
      setReview(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to verify result.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-4 text-center">
      <div
        className="grid grid-cols-2 gap-2 text-3xl font-bold tabular-nums"
        aria-label="KitchenScore live score"
      >
        {score.scores.map((points, i) => (
          <div
            key={i}
            className={
              i
                ? "rounded-xl bg-amber-50 py-2 text-amber-900"
                : "rounded-xl bg-emerald-50 py-2 text-emerald-900"
            }
          >
            {points}
          </div>
        ))}
      </div>
      <div role="status" className="my-3 text-sm font-semibold text-wq-ink">
        {pending ? (
          <>
            <p>
              Team {score.winner === 0 ? "A" : "B"} wins ·{" "}
              {score.scores.join("–")}
            </p>
            <p className="text-wq-ink-soft">
              Submitted by {score.submittedBy} · Awaiting confirmation
            </p>
          </>
        ) : score.status === "assigned" ? (
          "Waiting for " + access.name + " to start"
        ) : score.winner !== null ? (
          "Waiting for " + access.name + " to submit"
        ) : (
          "Live scoring via KitchenScore · " + access.name
        )}
      </div>
      {pending && (
        <div className="flex flex-wrap justify-center gap-2">
          {review ? (
            <>
              <p className="text-sm">
                Return the game to the umpire for correction? They can undo the
                last rally.
              </p>
              <button
                disabled={busy}
                className="wq-btn wq-btn-soft"
                onClick={() => setReview(false)}
              >
                Back
              </button>
              <button
                disabled={busy}
                className="wq-btn wq-btn-primary"
                onClick={() => decide("review", score)}
              >
                Return to umpire
              </button>
            </>
          ) : (
            <>
              <button
                disabled={busy}
                className="wq-btn wq-btn-soft"
                onClick={() => setReview(true)}
              >
                Review result
              </button>
              <button
                disabled={busy}
                className="wq-btn wq-btn-primary"
                onClick={() => decide("confirm", score)}
              >
                Confirm result
              </button>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function Handoff({
  score,
  session,
  court,
  onConnect,
}: {
  score: Score;
  session: LocalSession;
  court: string;
  onConnect: () => void;
}) {
  const [error, setError] = useState("");
  if (score.status === "result_pending")
    return (
      <PikolLiveScore
        session={session}
        matchId={score.id}
        access={{
          court,
          ref: "unattended",
          status: "approved",
          name: score.submittedBy || "Umpire",
          match: score,
        }}
      />
    );
  return (
    <div className="my-3 rounded-xl bg-amber-50 p-3 text-center text-sm text-amber-950">
      <strong>
        {score.winner !== null
          ? "Game over"
          : score.manual
            ? "Organizer control"
            : score.status === "assigned"
              ? "Match assigned"
              : "Paused"}{" "}
        · {score.scores.join("–")}
      </strong>
      <p className="my-2">
        {score.manual
          ? "Use the organizer controls to finish the game."
          : "Umpire disconnected"}
      </p>
      <button className="wq-btn wq-btn-soft" onClick={onConnect}>
        Connect new umpire
      </button>
      {score.clock.status === "paused" && score.winner === null && (
        <button
          className="wq-btn wq-btn-ghost"
          onClick={async () => {
            try {
              await manageCourt(session, "manual", court, undefined, {
                matchId: score.id,
                version: score.version,
              });
            } catch (e) {
              setError(e instanceof Error ? e.message : "Refresh the court.");
            }
          }}
        >
          Resume manually
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
