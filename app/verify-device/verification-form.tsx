"use client";

import { useFormStatus } from "react-dom";
import { resendDeviceCodeAction, switchAccountAction, verifyDeviceCodeAction } from "@/app/auth/actions";

function VerifyButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-busy={pending}>{pending ? "Opening Wrenque…" : "Verify & continue"}</button>;
}

function ResendButton() {
  const { pending } = useFormStatus();
  return <button className="wq-auth-secondary" type="submit" disabled={pending} aria-busy={pending}>{pending ? "Sending…" : "Resend code"}</button>;
}

function SwitchAccountButton() {
  const { pending } = useFormStatus();
  return <button className="wq-auth-link-button" type="submit" disabled={pending}>{pending ? "Signing out…" : "Use a different account"}</button>;
}

export function VerificationForm() {
  return (
    <>
      <form action={verifyDeviceCodeAction} className="wq-auth-form">
        <label htmlFor="device-code">Six-digit code
          <input
            id="device-code"
            className="wq-code-input"
            name="code"
            type="text"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            minLength={6}
            autoComplete="one-time-code"
            placeholder="· · · · · ·"
            required
          />
        </label>
        <label className="wq-check-label" htmlFor="remember-device">
          <input id="remember-device" type="checkbox" name="rememberDevice" />
          <span>Remember this device for 30 days</span>
        </label>
        <p className="wq-auth-small wq-auth-device-note">Remembering this device skips future email codes. Venue access and control are still checked separately.</p>
        <VerifyButton />
      </form>
      <div className="wq-auth-secondary-actions">
        <form action={resendDeviceCodeAction}><ResendButton /></form>
        <form action={switchAccountAction}><SwitchAccountButton /></form>
      </div>
    </>
  );
}
