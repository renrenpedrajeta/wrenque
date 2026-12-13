"use client";

import Link from "next/link";
import { useActionState } from "react";
import { savePlayerProfileAction, type PlayerProfileActionState } from "@/app/player/profile-actions";
import { PLAYER_PROFILE_CONSENT_VERSION, PLAYER_PROFILE_SKILLS } from "@/app/player/profile-constants";
import { ProfilePhotoSlot } from "@/app/player/profile-photo-slot";
import { AnimatedAvatar } from "@/app/player/animated-avatar";

const EMPTY: PlayerProfileActionState = {};

export function PlayerProfileSetupForm({
  profile,
}: {
  profile: {
    displayName: string | null;
    skillLevel: string | null;
    consented: boolean;
    photos: Array<{ slot: number; signedUrl: string | null }>;
  };
}) {
  const [state, action, pending] = useActionState(savePlayerProfileAction, EMPTY);
  const photoUrls = profile.photos.map((photo) => photo.signedUrl);
  const completePhotos = profile.photos.filter((photo) => photo.signedUrl).length === 4;

  return (
    <>
      <p className="wq-player-intro">Let’s get you ready for the court. Your setup can be saved in steps.</p>
      {state.error && <p className="wq-admin-error" role="alert">{state.error}</p>}
      {state.notice && <p className="wq-player-message" role="status">{state.notice}</p>}

      <form action={action} className="wq-auth-form wq-profile-fields">
        <label htmlFor="player-display-name">
          Player name <span className="wq-required-label">Required</span>
          <input
            id="player-display-name"
            name="displayName"
            type="text"
            autoComplete="nickname"
            maxLength={80}
            minLength={1}
            defaultValue={profile.displayName ?? ""}
            placeholder="Name or nickname"
            required
            disabled={pending}
          />
        </label>
        <label htmlFor="player-global-skill">
          Global skill level <span className="wq-required-label">Required</span>
          <select id="player-global-skill" name="skillLevel" defaultValue={profile.skillLevel ?? ""} required disabled={pending}>
            <option value="" disabled>Select your skill level</option>
            {PLAYER_PROFILE_SKILLS.map((skill) => <option value={skill.id} key={skill.id}>{skill.label}</option>)}
          </select>
          <span className="wq-auth-small">This global profile choice will not change any venue’s roster or skill records.</span>
        </label>
        <div className="wq-player-consent">
          <label htmlFor="player-photo-disclosure">
            <input id="player-photo-disclosure" name="photoDisclosure" type="checkbox" defaultChecked={profile.consented} disabled={pending} />
            <span>Your name, skill level, and uploaded photos may appear on venue screens during Wrenque match introductions.</span>
          </label>
          <details>
            <summary>Review photo display use</summary>
            <p>Wrenque stores your photos privately. A future match-introduction feature may show them on venue displays. They are not published as public image URLs.</p>
            <p>Disclosure version: {PLAYER_PROFILE_CONSENT_VERSION}</p>
          </details>
        </div>
        <button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving profile…" : profile.displayName ? "Save and complete profile" : "Complete profile"}
        </button>
      </form>

      <section className="wq-player-avatar-section" aria-labelledby="player-avatar-heading">
        <div>
          <h2 id="player-avatar-heading">Your animated avatar</h2>
          <p>Upload four photos in order. Photo 1 appears first for 3.75 seconds, followed by Photos 2–4 for 0.75 seconds each.</p>
        </div>
        <AnimatedAvatar photos={photoUrls} />
      </section>

      <section className="wq-player-photos" aria-label="Required profile photos">
        {profile.photos.map((photo) => <ProfilePhotoSlot key={photo.slot} slot={photo.slot} initialUrl={photo.signedUrl} />)}
      </section>
      <div className="wq-player-setup-footer">
        <span>{profile.photos.filter((photo) => photo.signedUrl).length} of 4 photos saved{completePhotos ? " · Avatar ready" : ""}</span>
        {profile.displayName ? <Link href="/player/profile">Back to profile</Link> : <Link href="/">Back to Wrenque</Link>}
      </div>
    </>
  );
}
