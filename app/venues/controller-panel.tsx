import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import { acquireVenueControlAction } from "@/app/venues/actions";
import { ActionSubmitButton } from "@/app/venues/action-submit-button";

export function ControllerPanel({ venueId, venueName, status, error }: {
  venueId: string;
  venueName: string;
  status: "available" | "owned" | "controlled_elsewhere" | "disabled";
  error?: string;
}) {
  const otherDeviceControls = status === "controlled_elsewhere";
  const errorMessage = error === "control-unavailable"
    ? "We couldn’t open this venue just yet. Try again, or return to venue selection."
    : error;
  return <main className="wq-auth"><section className="wq-auth-card">
    <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /> · DEVICE CONTROL</p>
    <h1>{venueName}</h1>
    {errorMessage ? <p role="alert" className="wq-admin-error">{errorMessage}</p> : null}
    {status === "disabled" ? <>
      <p>Venue access is temporarily unavailable. Please try again later.</p>
    </> : null}
    {status !== "disabled" && otherDeviceControls ? <>
      <h2 className="wq-control-confirm-title">Transfer venue control?</h2>
      <p role="alert">Another device is currently managing this venue. Continuing will disconnect it from venue control and prevent it from making changes.</p>
      <form action={acquireVenueControlAction}>
        <input type="hidden" name="venueId" value={venueId} />
        <label className="wq-transfer-confirm" htmlFor="confirm-takeover">
          <input id="confirm-takeover" type="checkbox" name="confirmTakeover" value="on" required />
          <span>I understand this transfers control to this device.</span>
        </label>
        <div className="wq-control-actions">
          <a className="wq-control-cancel" href="/venues">Cancel</a>
          <ActionSubmitButton pendingLabel="Transferring…">Transfer Control</ActionSubmitButton>
        </div>
      </form>
    </> : status !== "disabled" && status === "owned" ? <>
      <p>This device already has control. Resume your saved Wrenque session.</p>
      <form action={acquireVenueControlAction}>
        <input type="hidden" name="venueId" value={venueId} />
        <ActionSubmitButton pendingLabel="Opening Wrenque…">Resume Wrenque</ActionSubmitButton>
      </form>
    </> : status !== "disabled" ? <>
      <p>This venue is ready. Take control to open its saved session.</p>
      <form action={acquireVenueControlAction}>
        <input type="hidden" name="venueId" value={venueId} />
        <ActionSubmitButton pendingLabel="Opening Wrenque…">Take Control</ActionSubmitButton>
      </form>
    </> : null}
    {!(status !== "disabled" && otherDeviceControls) ? <a href="/venues">Back to venue selection</a> : null}
  </section></main>;
}
