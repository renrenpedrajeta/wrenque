"use client";

import { useActionState } from "react";
import Link from "next/link";
import { playerAuthAction, resetPlayerChallengeAction, type PlayerAuthState } from "@/app/player/actions";

const EMPTY: PlayerAuthState = { stage: "email" };

export function PlayerLoginForm({ initialState = EMPTY }: { initialState?: PlayerAuthState }) {
  const [state, action, pending] = useActionState(playerAuthAction, initialState);
  const verifying = state.stage === "verify";

  return (
    <>
      {state.notice && <p className="wq-player-message" role="status">{state.notice}</p>}
      {state.error && <p className="wq-admin-error" role="alert">{state.error}</p>}
      {!verifying ? (
        <form action={action} className="wq-auth-form">
          <input type="hidden" name="intent" value="send" />
          <label htmlFor="player-email">
            Email address
            <input id="player-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} />
          </label>
          <button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? "Sending code…" : "Send Code"}
          </button>
        </form>
      ) : (
        <>
          <p className="wq-player-code-description">Enter the six-digit code sent to <strong>{state.email}</strong>. It expires in 10 minutes.</p>
          <form action={action} className="wq-auth-form">
            <input type="hidden" name="intent" value="verify" />
            <input type="hidden" name="email" value={state.email ?? ""} />
            <label htmlFor="player-code">
              Six-digit code
              <input id="player-code" name="code" className="wq-code-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} aria-describedby="player-code-help" required />
            </label>
            <p id="player-code-help" className="wq-auth-small">Verification codes can be tried up to five times.</p>
            <button type="submit" disabled={pending} aria-busy={pending}>
              {pending ? "Verifying…" : "Verify & Continue"}
            </button>
          </form>
          <div className="wq-player-auth-actions">
            <form action={action}>
              <input type="hidden" name="intent" value="resend" />
              <input type="hidden" name="email" value={state.email ?? ""} />
              <button className="wq-auth-link-button" type="submit" disabled={pending}>Resend code</button>
            </form>
            <form action={resetPlayerChallengeAction}>
              <button className="wq-auth-link-button" type="submit">Use a different email</button>
            </form>
          </div>
        </>
      )}
      <Link className="wq-player-back" href="/">Back to Wrenque</Link>
    </>
  );
}
