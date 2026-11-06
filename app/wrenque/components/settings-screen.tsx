"use client";

import Link from "next/link";

import AppShell from "@/app/wrenque/components/app-shell";
import { ArrowLeftIcon, CheckCircleIcon, SettingsIcon } from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { KING_QUEEN_AVAILABLE } from "@/app/wrenque/lib/feature-availability";

export default function SettingsScreen() {
  const { state, getActiveSession, setPikolScoreIntegrationEnabled, setVoiceMatchAnnouncerEnabled, setVoiceMatchAnnouncerVoice } = useWrenQue();
  const session = getActiveSession(state);
  const enabled = session?.pikolScoreIntegrationEnabled === true;
  const voiceEnabled = session?.voiceMatchAnnouncerEnabled === true;
  const selectedVoice = session?.voiceMatchAnnouncerVoice === "voice2" ? "voice2" : "voice1";

  const modes = [
    { name: "Skill-Based Matchmaking", available: true, detail: "Available through Auto Fill skill filters and team balancing." },
    { name: "Winners vs. Losers", available: false },
    { name: "King & Queen of the Court", available: KING_QUEEN_AVAILABLE, detail: "Premade teams with independent winner-stays-on court rotations." },
    { name: "Round Robin / Tournament", available: false },
    { name: "Singles & Mixed Doubles", available: false },
    { name: "Adaptive Challenge", available: false },
    { name: "Social Mixer", available: false },
    { name: "Comeback Ladder", available: false },
    { name: "Court Rotation Optimizer", available: false },
    { name: "Rivalry Mode", available: false },
    { name: "Level-Up Mode", available: false },
  ] as const;

  return (
    <AppShell>
      <main className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1b2036] sm:text-3xl">
              Settings
            </h1>
            <p className="mt-1 text-sm text-wq-ink-soft">
              Configure options for the current open-play session.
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
              Choose how matches are organized during your session.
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
                <span className={`wq-badge shrink-0 ${mode.available ? "wq-badge-live" : "wq-badge-soft"}`}>
                  {mode.available ? "Available" : "Coming Soon"}
                </span>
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
                    Pikol Score Integration
                  </h2>
                  <span className="wq-badge wq-badge-soft">UI preview</span>
                </div>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-wq-ink-soft">
                  Show or hide the Connect QR button on each court for this session.
                  QR scanning and umpire connections are not active yet.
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
                aria-label="Pikol Score Integration"
                checked={enabled}
                disabled={!session}
                onChange={(event) =>
                  setPikolScoreIntegrationEnabled(event.target.checked)
                }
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
      </main>
    </AppShell>
  );
}
