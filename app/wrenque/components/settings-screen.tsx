"use client";
import { manageCourt, ownerKey } from "../lib/local-pairing-client";

import { useRouter } from "next/navigation";
import { progress } from "@/app/wrenque/lib/tournament-play";
import Link from "next/link";
import { useEffect, useState } from "react";

import AppShell from "@/app/wrenque/components/app-shell";
import { ArrowLeftIcon, CheckCircleIcon, SettingsIcon } from "@/app/wrenque/components/icons";
import Modal from "@/app/wrenque/components/modal";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { KING_QUEEN_AVAILABLE } from "@/app/wrenque/lib/feature-availability";
import { endOfficialTournament, deactivateTournamentRegistration, activateTournamentRegistration, checkTournamentActivation, getOperationalSyncStatus, getSnapshot, isTournamentRegistrationActive, subscribe, type TournamentActivationCheck } from "@/app/wrenque/lib/store";

type ActivationDialog = { kind: "confirm" } | { kind: "saving" } | { kind: "blocked"; check: Exclude<TournamentActivationCheck, { ok: true }> };

export default function SettingsScreen() {
  const { state, getActiveSession, setPikolScoreIntegrationEnabled, setVoiceMatchAnnouncerEnabled, setVoiceMatchAnnouncerVoice, setWinnersVsLosersEnabled, setSocialMixerEnabled, setLockInPartnersEnabled } = useWrenQue();
  const session = getActiveSession(state);
  const enabled = session?.pikolScoreIntegrationEnabled === true;
  const voiceEnabled = session?.voiceMatchAnnouncerEnabled === true;
  const winnersVsLosersEnabled = session?.winnersVsLosersEnabled === true;
  const lockInPartnersEnabled = session?.lockInPartnersEnabled === true;
  const tournamentEnabled = !!session?.tournament;
  const [activationDialog, setActivationDialog] = useState<ActivationDialog | null>(null);
  const [exitId, setExitId] = useState<string | null>(null);
  const router = useRouter();
  const [review, setReview] = useState<{ snapshot: string; id: string; counts: ReturnType<typeof progress> } | null>(null);
  const selectedVoice = session?.voiceMatchAnnouncerVoice === "voice2" ? "voice2" : "voice1";

  const checkedModes: Record<string, boolean> = {
    "Social Mixer": session?.socialMixerEnabled === true,
    "Winners vs. Losers": winnersVsLosersEnabled,
    "Lock-in Partners": lockInPartnersEnabled,
    "Round Robin / Tournament": tournamentEnabled,
  };

  const modes = [
    { name: "Skill-Based Matchmaking", available: true, detail: "Available through Auto Fill skill filters and team balancing." },
    { name: "Winners vs. Losers", available: true, detail: "Use current-session results to compare eligible Auto Fill groups." },
    { name: "King & Queen of the Court", available: KING_QUEEN_AVAILABLE, detail: "Premade teams with independent winner-stays-on court rotations." },
    { name: "Round Robin / Tournament", available: true, detail: "Fixed doubles teams, Round Robin matches and tournament playoffs." },
    { name: "Singles & Mixed Doubles", available: false },
    { name: "Adaptive Challenge", available: false },
    { name: "Social Mixer", available: true, detail: "Prioritize different teammates when using Auto Fill to encourage social interaction and partner variety." },
    { name: "Comeback Ladder", available: false },
    { name: "Court Rotation Optimizer", available: false },
    { name: "Rivalry Mode", available: false },
    { name: "Level-Up Mode", available: false },
    { name: "Lock-in Partners", available: true, detail: "Keep selected partners together during Auto Fill and game creation." },
  ] as const;

  function requestTournamentActivation() {
    setReview(null);
    setExitId(null);
    const check = checkTournamentActivation();
    setActivationDialog(check.ok ? { kind: "confirm" } : { kind: "blocked", check });
  }

  function confirmTournamentActivation() {
    const result = review && exitId ? endOfficialTournament(exitId, review.snapshot) : exitId ? deactivateTournamentRegistration(exitId) : activateTournamentRegistration();
    if (result.ok && review && getOperationalSyncStatus().mode === "local") router.push("/wrenque?ended=" + review.id);
    if (result.ok) setActivationDialog(getOperationalSyncStatus().mode === "server" ? { kind: "saving" } : null);
    else setActivationDialog({ kind: "blocked", check: result });
  }

  useEffect(() => {
    if (activationDialog?.kind !== "saving") return;
    const checkSave = () => {
      const status = getOperationalSyncStatus();
      const currentSession = getActiveSession(getSnapshot());
      if ((exitId ? currentSession?.id === exitId && !currentSession.tournament : isTournamentRegistrationActive(currentSession)) && status.state === "saved") {
        setActivationDialog(null);
        if (review && currentSession?.tournamentArchives?.some(entry => entry.termination.tournamentId === review.id)) router.push("/wrenque?ended=" + review.id);
      }
      else if (status.mode === "server" && status.state !== "saving") {
        setActivationDialog({ kind: "blocked", check: { ok: false, reason: "persistence" } });
      }
    };
    const unsubscribe = subscribe(checkSave);
    queueMicrotask(checkSave);
    return unsubscribe;
  }, [activationDialog?.kind, getActiveSession, exitId, review, router]);

  function activationBlockMessage(check: Exclude<TournamentActivationCheck, { ok: true }>) {
    if (check.reason === "live-matches") return <>Please finish all ongoing matches before switching modes.{check.courtNames?.length ? <span className="mt-2 block font-semibold">Occupied courts: {check.courtNames.join(", ")}</span> : null}</>;
    if (check.reason === "persistence") return "Venue data is not safely saved. Resolve the operational save status, then try again.";
    if (check.reason === "king-queen") return "Resolve existing King & Queen proposals or reservations before clearing the Game Queue.";
    if (check.reason === "changed") return "The tournament changed. Review the current match counts and try again.";
    if (check.reason === "registration-only") return "An initialized tournament cannot be turned off through registration.";
    if (check.reason === "already-active") return "Tournament Registration is already active.";
    return "Start an active session before enabling Tournament Mode.";
  }

  return (
    <AppShell>
      <main className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1b2036] sm:text-3xl">
              Settings
            </h1>
            <p className="mt-1 text-sm text-wq-ink-soft">
              Manage open-play preferences and venue data.
            </p>
          </div>
          <Link href="/wrenque" className="wq-btn wq-btn-ghost">
            <ArrowLeftIcon className="h-4 w-4" />
            Dashboard
          </Link>
        </header>

        <section aria-labelledby="matchmaking-modes-title" className="wq-card p-5 sm:p-6">
          <div>
            <h2 id="matchmaking-modes-title" className="text-base font-bold uppercase tracking-wide text-wq-ink">
              Matchmaking Modes
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-wq-ink-soft">
              {tournamentEnabled ? "Tournament Mode is active. Regular Open Play matchmaking is paused." : "Choose how matches are organized during your session."}
            </p>
          </div>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {modes.map((mode, index) => (
              <li key={mode.name} className="flex min-h-24 items-start justify-between gap-3 rounded-xl border border-wq-border bg-[#fafbfe] p-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-wq-ink-mute">{String(index + 1).padStart(2, "0")}</p>
                  <h3 className="mt-1 text-sm font-bold leading-snug text-wq-ink">{mode.name}</h3>
                  {"detail" in mode ? <p className="mt-1 text-xs leading-relaxed text-wq-ink-soft">{mode.detail}</p> : null}
                </div>
                {mode.name in checkedModes ? (
                  <label className="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-wq-border bg-white px-2.5 py-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
                    <span className="text-xs font-semibold text-wq-ink">{checkedModes[mode.name] ? "On" : "Off"}</span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={mode.name}
                      checked={checkedModes[mode.name]}
                      disabled={!session || (tournamentEnabled && mode.name !== "Round Robin / Tournament")}
                      onChange={(event) => {
                        if (mode.name === "Social Mixer") setSocialMixerEnabled(event.target.checked);
                        else if (mode.name === "Lock-in Partners") setLockInPartnersEnabled(event.target.checked);
                        else if (mode.name === "Winners vs. Losers") setWinnersVsLosersEnabled(event.target.checked);
                        else if (event.target.checked) requestTournamentActivation();
                        else if (session?.tournament?.lifecycle === "round-robin") {
                          const t = session.tournament;
                          setExitId(session.id);
                          setReview({ snapshot: JSON.stringify(t), id: t.schedule.id, counts: progress(t.schedule, t.play) });
                          setActivationDialog({ kind: "confirm" });
                        }
                        else if (session) { setReview(null); setExitId(session.id); setActivationDialog({ kind: "confirm" }); }
                      }}
                      className="h-5 w-9 cursor-pointer accent-[#6c4cf1] disabled:cursor-not-allowed"
                    />
                  </label>
                ) : (
                  <span className={`wq-badge shrink-0 ${mode.available ? "wq-badge-live" : "wq-badge-soft"}`}>
                    {mode.available ? "Available" : "Coming Soon"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="pikol-settings-title" className="wq-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-wq-purple-soft text-wq-purple-deep">
                <SettingsIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="pikol-settings-title" className="text-base font-bold text-wq-ink">
                    KitchenScore Integration
                  </h2>
                  <span className="wq-badge wq-badge-soft">Local pairing</span>
                </div>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-wq-ink-soft">
                  Invite an umpire by QR or code for Open Play or Round Robin matches. Turning this off disconnects all umpires.
                </p>
              </div>
            </div>

            <label className="flex shrink-0 cursor-pointer items-center gap-3 rounded-xl border border-wq-border bg-[#fafbfe] px-3 py-2.5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
              <span className="text-sm font-semibold text-wq-ink">
                {enabled ? "On" : "Off"}
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label="KitchenScore Integration"
                checked={enabled}
                disabled={!session || (!enabled && (process.env.NODE_ENV !== "development" || getOperationalSyncStatus().mode !== "local"))}
                onChange={async (event) => {
                  const checked = event.target.checked;
                  if (!session) return;
                  if (checked || localStorage.getItem(ownerKey(session.id))) {
                    try { await manageCourt(session, checked ? "enable" : "disable"); }
                    catch { window.alert(checked ? "Local pairing is unavailable. Check the Wrenque development configuration." : "Could not disconnect umpires. Please retry."); return; }
                  }
                  if (getActiveSession(getSnapshot())?.id === session.id) setPikolScoreIntegrationEnabled(checked);
                }}
                className="h-5 w-9 cursor-pointer accent-[#6c4cf1] disabled:cursor-not-allowed"
              />
            </label>
          </div>

          {session ? (
            <p className="mt-5 flex items-center gap-2 border-t border-wq-border pt-4 text-xs text-wq-ink-mute">
              <CheckCircleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              Setting applies to <span className="font-semibold text-wq-ink-soft">{session.name}</span> only. New sessions always start Off.
            </p>
          ) : (
            <p role="status" className="mt-5 border-t border-wq-border pt-4 text-sm text-wq-ink-mute">
              Start a session to configure this option. It is Off by default for every new session.
            </p>
          )}
        </section>

        <section aria-labelledby="voice-announcer-settings-title" className="wq-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-wq-purple-soft text-wq-purple-deep" aria-hidden="true">
                <span className="text-lg font-bold">♪</span>
              </span>
              <div className="min-w-0">
                <h2 id="voice-announcer-settings-title" className="text-base font-bold text-wq-ink">
                  Voice Match Announcer
                </h2>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-wq-ink-soft">
                  Enable or disable spoken announcements for live matches in this session. Announcements are played manually by the admin.
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-2">
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-wq-border bg-[#fafbfe] px-3 py-2.5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
                <span className="text-sm font-semibold text-wq-ink">{voiceEnabled ? "On" : "Off"}</span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Voice Match Announcer"
                  checked={voiceEnabled}
                  disabled={!session}
                  onChange={(event) => setVoiceMatchAnnouncerEnabled(event.target.checked)}
                  className="h-5 w-9 cursor-pointer accent-[#6c4cf1] disabled:cursor-not-allowed"
                />
              </label>
              {voiceEnabled ? (
                <div role="group" aria-label="Announcer voice" className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={selectedVoice === "voice1"}
                    className={`wq-btn px-4 ${selectedVoice === "voice1" ? "wq-btn-primary" : "wq-btn-ghost"}`}
                    onClick={() => setVoiceMatchAnnouncerVoice("voice1")}
                  >
                    Voice 1
                  </button>
                  <button
                    type="button"
                    aria-pressed={selectedVoice === "voice2"}
                    className={`wq-btn px-4 ${selectedVoice === "voice2" ? "wq-btn-primary" : "wq-btn-ghost"}`}
                    onClick={() => setVoiceMatchAnnouncerVoice("voice2")}
                  >
                    Voice 2
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          {session ? (
            <p className="mt-5 flex items-center gap-2 border-t border-wq-border pt-4 text-xs text-wq-ink-mute">
              <CheckCircleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              Setting applies to <span className="font-semibold text-wq-ink-soft">{session.name}</span> only. New sessions start Off.
            </p>
          ) : (
            <p role="status" className="mt-5 border-t border-wq-border pt-4 text-sm text-wq-ink-mute">
              Start a session to configure this option. It is Off by default for every new session.
            </p>
          )}
        </section>
        <section aria-labelledby="account-security-title" className="wq-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div>
            <h2 id="account-security-title" className="text-base font-bold text-wq-ink">Account security</h2>
            <p className="mt-1 text-sm text-wq-ink-soft">Review remembered devices and remove devices you no longer trust.</p>
          </div>
          <Link href="/account/security" className="wq-btn wq-btn-ghost">Manage remembered devices</Link>
        </section>
        <section aria-labelledby="backup-migration-title" className="wq-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div>
            <h2 id="backup-migration-title" className="text-base font-bold text-wq-ink">Backup &amp; migration</h2>
            <p className="mt-1 text-sm text-wq-ink-soft">Export browser data and review it for import into your venue. Requires venue admin access.</p>
          </div>
          <Link href="/venue-data-migration" className="wq-btn wq-btn-ghost">Open backup &amp; migration</Link>
        </section>
      </main>
      {activationDialog ? (
        <Modal
          title={activationDialog.kind === "confirm" ? (review ? "End Tournament?" : exitId ? "Turn Off Tournament Mode?" : "Switch to Tournament Mode?") : activationDialog.kind === "saving" ? "Saving mode change" : "Unable to Switch Mode"}
          onClose={() => { if (activationDialog.kind !== "saving") setActivationDialog(null); }}
        >
          <div className="space-y-4">
            {activationDialog.kind === "confirm" ? (
              <>
                {review ? <>
                  <div className="space-y-2 rounded-lg border border-wq-border bg-wq-purple-soft p-3">
                    <strong>{review.counts.round === -1 ? "Round Robin completed" : "Tournament is still in progress"}</strong>
                    <p>{review.counts.round === -1 ? "Return to Open Play and preserve all completed tournament results." : "Turning off Tournament Mode will forcefully end the current tournament. Unfinished matches will not be played, but completed results will be preserved."}</p>
                  </div>
                  <dl className="grid grid-cols-3 gap-2">{Object.entries({ Completed: review.counts.completed, Live: review.counts.live, Remaining: review.counts.scheduled }).map(([label, count]) => <div key={label} className="rounded-lg border border-wq-border p-2 text-center"><dt className="text-xs">{label}</dt><dd className="font-semibold">{count}</dd></div>)}</dl>
                  <p className="text-sm text-wq-ink-soft">This tournament cannot be resumed after ending it.</p>
                </> : exitId ? <>
                  <span aria-hidden="true" className="text-2xl text-amber-600">&#9888;</span>
                  <p>You are about to return to regular Open Play.</p>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-wq-ink-soft">
                    <li>Current tournament team registrations will be cleared and partnerships released.</li>
                    <li>Regular Open Play matchmaking will resume with empty Waiting and Game Queues.</li>
                    <li>Saved player profiles and completed match history will be preserved.</li>
                  </ul>
                </> : <><p className="text-sm leading-relaxed text-wq-ink-soft">You are about to switch your current open-play session to Round Robin Tournament Mode.</p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-wq-ink-soft">
                  <li>The Waiting Queue and Game Queue will be cleared.</li>
                  <li>Players must register as fixed doubles teams.</li>
                  <li>Regular open-play matchmaking will be paused.</li>
                  <li>Player profiles, completed matches, and historical rankings will be preserved.</li>
                </ul>
                <p className="rounded-lg border border-wq-border bg-[#fafbfe] px-3 py-2 text-xs text-wq-ink-soft">This phase opens Tournament Registration only. Scheduling and tournament play are not available yet.</p></>}
                <div className="flex justify-end gap-2 border-t border-wq-border pt-4">
                  <button type="button" className="wq-btn wq-btn-ghost" onClick={() => setActivationDialog(null)}>{review ? "Go Back" : "Cancel"}</button>
                  <button type="button" className="wq-btn wq-btn-primary" onClick={confirmTournamentActivation}>{review ? (review.counts.round === -1 ? "End Tournament" : "Force End Tournament") : exitId ? "Turn Off Tournament Mode" : "Switch to Tournament"}</button>
                </div>
              </>
            ) : activationDialog.kind === "saving" ? (
              <p role="status" className="rounded-lg border border-wq-border bg-[#fafbfe] px-3 py-3 text-sm text-wq-ink-soft">Saving the confirmed mode change to the venue. The queues and Tournament Registration state will update together after the server accepts it.</p>
            ) : (
              <>
                <p role="alert" className="rounded-lg border border-wq-border bg-[#fafbfe] px-3 py-3 text-sm leading-relaxed text-wq-ink">{activationBlockMessage(activationDialog.check)}</p>
                <div className="flex justify-end border-t border-wq-border pt-4">
                  <button type="button" className="wq-btn wq-btn-ghost" onClick={() => setActivationDialog(null)}>Close</button>
                </div>
              </>
            )}
          </div>
        </Modal>
      ) : null}
    </AppShell>
  );
}
